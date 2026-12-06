import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { capsFor } from "@/lib/altana/client";
import { capsToJson } from "@/lib/altana/session";
import { issueAuthCookie } from "@/lib/auth";
import { CELO_FEE_RESERVE, CELO_KEEP_FLOOR, GUARD_TOKENS, GUARD_V1, PRESETS } from "@/lib/config";
import { celoNeeds, toCeloFees } from "@/lib/rebalance/fees";
import * as s from "@/lib/db/schema";
import { freshDb } from "./pglite";

const state = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock("@/lib/db/client", () => ({ getRepo: () => state.repo }));
vi.mock("@/lib/chain/reads", async (orig) => ({
  ...(await orig<typeof import("@/lib/chain/reads")>()),
  readHoldings: vi.fn(),
  readTwapPrices: vi.fn(async () => ({ USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 })),
  readGuardLimits: vi.fn(async () => ({ remainingNotionalUsd: 50, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 60, maxSwaps: 24 })),
  readAllowances: vi.fn(async () => []),
  readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n), // fee 5 CELO → reserve at the 10 CELO floor
}));

const { readHoldings, readGuardLimits, readAllowances, readRegistrationFee } = await import("@/lib/chain/reads");
const portfolio = await import("@/app/api/portfolio/route");
const holdingsRoute = await import("@/app/api/holdings/route");

const AUTH = "a".repeat(32);
const W = "0x1111111111111111111111111111111111111111" as const;
const K = "0x2222222222222222222222222222222222222222" as const;
const PRICES = { USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 };
// $100 investable: 40 USDT, 30 USD of gold, 30 USD of CELO above the kept 10 CELO.
const AT_GRANT = { USDT: 40_000_000n, XAUT0: 10_000n, CELO: 70n * 10n ** 18n };

let db: Awaited<ReturnType<typeof freshDb>>["db"];
let repo: Awaited<ReturnType<typeof freshDb>>["repo"];
let pid: string;
let sid: string;
beforeEach(async () => {
  ({ db, repo } = await freshDb());
  state.repo = repo;
  vi.stubEnv("AUTH_SECRET", AUTH);
  vi.mocked(readHoldings).mockResolvedValue(AT_GRANT);
  pid = await repo.createPortfolio(await repo.ensureUser(W), "balanced", PRESETS.balanced);
  sid = await repo.createPendingSession(W, K, "v1:sealed", { caps: capsToJson(capsFor(AT_GRANT, PRICES, CELO_FEE_RESERVE, CELO_KEEP_FLOOR)), expiresAt: new Date("2027-01-01Z") });
  await repo.activateSession(W, K, new Date("2027-01-01Z"), capsToJson(capsFor(AT_GRANT, PRICES, CELO_FEE_RESERVE, CELO_KEEP_FLOOR)));
});
afterEach(() => vi.unstubAllEnvs());

const cookie = () => issueAuthCookie(W).split(";")[0];
const get = (auth = true) => portfolio.GET(new Request("http://x/api/portfolio", { headers: auth ? { cookie: cookie() } : {} }));
const patch = (body: unknown, auth = true) =>
  portfolio.PATCH(new Request("http://x/api/portfolio", { method: "PATCH", headers: auth ? { cookie: cookie() } : {}, body: JSON.stringify(body) }));
const rows = async () => ({ p: (await db.select().from(s.portfolios))[0], k: (await db.select().from(s.sessionKeys))[0] });

describe("/api/portfolio", () => {
  it("401 without the auth cookie", async () => {
    expect((await get(false)).status).toBe(401);
    expect((await patch({ status: "paused" }, false)).status).toBe(401);
  });

  it("GET returns the dashboard, never the session secret", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(JSON.stringify(b)).not.toContain("v1:sealed");
    expect(b.portfolio.id).toBe(pid);
    expect(b.targets).toEqual(PRESETS.balanced);
    expect(b.holdings).toEqual({ USDT: "40000000", XAUT0: "10000", CELO: "70000000000000000000" });
    expect(b.totalUsd).toBeCloseTo(100);
    expect(b.weights.USDT).toBeCloseTo(4000);
    expect(b.session).toMatchObject({ address: K, status: "active" });
    expect(b.limits).toEqual({ remainingNotionalUsd: 50, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 60, maxSwaps: 24 });
    expect(b.trades).toEqual([]);
    expect(b.portfolio.lastCheckedAt).toBeNull();
    expect(b.needsLimitUpdate).toBe(false);
    expect(b.next).toBe("initial"); // the planner's verdict: no trade yet, and the v2 mix still lacks BTC and ETH
    expect(b.minTradeUsd).toBe(2);
    expect(b.wallet).toBe(W.toLowerCase()); // the signed-in wallet, so the dashboard can match it to its signer
  });

  it("GET reports a too-small rebalance the same way the agent's planner does", async () => {
    vi.stubEnv("MIN_TRADE_USD", "50");
    await db.update(s.portfolios).set({ lastRebalanceAt: new Date("2026-01-01Z") }).where(eq(s.portfolios.id, pid));
    // $100: 34 USDT, $36 gold, $30 CELO: gold is 6 points over target, but each order is under $50.
    vi.mocked(readHoldings).mockResolvedValue({ USDT: 34_000_000n, XAUT0: 12_000n, CELO: 70n * 10n ** 18n });
    const b = await (await get()).json();
    expect(b.next).toBe("orders_too_small");
    expect(b.minTradeUsd).toBe(50);
    // What each holding needs (the planner's diff), so the dashboard can say why nothing trades.
    expect(b.gaps.map((g: { asset: string; side: string; usd: number }) => [g.asset, g.side, Math.round(g.usd)]))
      .toEqual([["CELO", "sell", 30], ["WBTC", "buy", 20], ["WETH", "buy", 15], ["XAUT0", "sell", 11]]);
  });

  it("GET marks a wallet with no limits on the current guard as legacy (v1) and returns the v1 guard", async () => {
    vi.stubEnv("GUARD_ADDRESS", "0x3333333333333333333333333333333333333333");
    vi.mocked(readGuardLimits).mockResolvedValueOnce({ remainingNotionalUsd: 0, swapsLeft: 0, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 0 });
    const b = await (await get()).json();
    expect(b.legacy).toBe(true);
    expect(b.guard).toBe(GUARD_V1);
  });

  it("GET marks a v1 portfolio (targets outside the v2 assets) as legacy even with no active session", async () => {
    vi.stubEnv("GUARD_ADDRESS", "0x3333333333333333333333333333333333333333");
    await db.update(s.portfolios).set({ targets: { USDT: 4000, XAUT0: 3000, CELO: 3000 } }).where(eq(s.portfolios.id, pid));
    await db.update(s.sessionKeys).set({ status: "invalid" });
    const b = await (await get()).json();
    expect(b.legacy).toBe(true);
    expect(b.guard).toBe(GUARD_V1);
  });

  it("GET reports a wallet set up on the current guard as not legacy", async () => {
    vi.stubEnv("GUARD_ADDRESS", "0x3333333333333333333333333333333333333333");
    const b = await (await get()).json();
    expect(b.legacy).toBe(false);
    expect(b.guard).toBe("0x3333333333333333333333333333333333333333");
  });

  it("GET returns the user's notifications, newest first", async () => {
    const [u] = await db.select().from(s.users);
    await repo.addNotification(u.id, "first");
    await repo.addNotification(u.id, "second");
    const other = await repo.ensureUser("0x3333333333333333333333333333333333333333");
    await repo.addNotification(other, "not yours");
    await db.update(s.notifications).set({ createdAt: new Date("2026-01-01Z") }).where(eq(s.notifications.body, "first"));
    const b = await (await get()).json();
    expect(b.notifications.map((n: { body: string }) => n.body)).toEqual(["second", "first"]);
    expect(Object.keys(b.notifications[0]).sort()).toEqual(["body", "createdAt", "id"]);
  });

  it("needsLimitUpdate once total value > 1.5 × value at grant", async () => {
    vi.mocked(readHoldings).mockResolvedValue({ ...AT_GRANT, USDT: 89_000_000n }); // $149
    expect((await (await get()).json()).needsLimitUpdate).toBe(false);
    vi.mocked(readHoldings).mockResolvedValue({ ...AT_GRANT, USDT: 91_000_000n }); // $151
    expect((await (await get()).json()).needsLimitUpdate).toBe(true);
  });

  it("GET returns the live Altana fee amounts", async () => {
    expect((await (await get()).json()).celoFees).toEqual(toCeloFees(celoNeeds(5n * 10n ** 18n)));
  });

  it("GET still answers when the fee read fails: celoFees null, all CELO kept out of the total", async () => {
    vi.mocked(readRegistrationFee).mockRejectedValueOnce(new Error("stale feed"));
    const res = await get();
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.celoFees).toBeNull();
    expect(b.totalUsd).toBeCloseTo(70); // 40 USDT + $30 gold, no CELO
  });

  it("GET returns total fees of confirmed trades and the next check time", async () => {
    const leg = (status: "ok" | "failed", feeUsd: number) =>
      ({ portfolioId: pid, asset: "XAUT0", side: "buy" as const, amountIn: "1", usd: 1, feeUsd, reason: "drift", status });
    await db.insert(s.trades).values([leg("ok", 0.004), leg("ok", 0.01), leg("failed", 0.5)]);
    const b = await (await get()).json();
    expect(b.feesUsd).toBeCloseTo(0.014);
    expect(Date.parse(b.nextCheckAt)).not.toBeNaN();
  });

  it("GET reads approvals on the current guard", async () => {
    const guard = "0x3333333333333333333333333333333333333333";
    vi.stubEnv("GUARD_ADDRESS", guard);
    const approvals = [{ asset: "USDT", raw: "5", unlimited: false }];
    vi.mocked(readAllowances).mockResolvedValueOnce(approvals as never);
    const b = await (await get()).json();
    expect(vi.mocked(readAllowances)).toHaveBeenLastCalledWith(W.toLowerCase(), guard, GUARD_TOKENS);
    expect(b.approvals).toEqual(approvals);
  });

  it("GET reads v1 approvals for a legacy wallet", async () => {
    vi.stubEnv("GUARD_ADDRESS", "0x3333333333333333333333333333333333333333");
    vi.mocked(readGuardLimits).mockResolvedValueOnce({ remainingNotionalUsd: 0, swapsLeft: 0, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 0 });
    await get();
    expect(vi.mocked(readAllowances)).toHaveBeenLastCalledWith(W.toLowerCase(), GUARD_V1, ["USDT", "XAUT0", "CELO"]);
  });

  it("GET still answers with approvals null when the allowance read fails", async () => {
    vi.stubEnv("GUARD_ADDRESS", "0x3333333333333333333333333333333333333333");
    vi.mocked(readAllowances).mockResolvedValueOnce(null);
    const res = await get();
    expect(res.status).toBe(200);
    expect((await res.json()).approvals).toBeNull();
  });

  it("GET returns approvals null when no guard is configured", async () => {
    vi.stubEnv("GUARD_ADDRESS", "");
    expect((await (await get()).json()).approvals).toBeNull();
  });

  it("PATCH an unknown preset → 400; a known one switches targets", async () => {
    expect((await patch({ preset: "yolo" })).status).toBe(400);
    expect((await patch({ status: "deleted" })).status).toBe(400);
    expect((await patch({ preset: "growth" })).status).toBe(200);
    const { p } = await rows();
    expect([p.preset, p.targets]).toEqual(["growth", PRESETS.growth]);
  });

  it("PATCH a new preset leaves a notice in Activity; the same preset or a status change does not", async () => {
    const notices = async () => (await db.select().from(s.notifications)).map((n) => n.body);
    await patch({ preset: "growth" });
    await patch({ preset: "growth" });
    await patch({ status: "paused" });
    expect(await notices()).toEqual(["Mix changed from Balanced to Growth. The agent moves toward it on its next checks."]);
  });

  it("PATCH revoked deletes the session secret and revokes the portfolio", async () => {
    expect((await patch({ status: "revoked" })).status).toBe(200);
    const { p, k } = await rows();
    expect([k.id, k.status, k.secretEnc]).toEqual([sid, "revoked", null]);
    expect(p.status).toBe("revoked");
    // After Stop the owner still sees balances and activity, read-only.
    const res = await get();
    expect(res.status).toBe(200);
    const b = await res.json();
    expect([b.portfolio.id, b.portfolio.status, b.session]).toEqual([pid, "revoked", null]);
    expect((await patch({ status: "active" })).status).toBe(404); // nothing to change on a stopped portfolio
  });

  it("GET shows the live portfolio, not an older stopped one", async () => {
    await patch({ status: "revoked" });
    const next = await repo.createPortfolio(await repo.ensureUser(W), "growth", PRESETS.growth);
    expect((await (await get()).json()).portfolio.id).toBe(next);
  });

  it("PATCH paused / active toggles the portfolio only", async () => {
    await patch({ status: "paused" });
    const { p, k } = await rows();
    expect([p.status, k.status, k.secretEnc]).toEqual(["paused", "active", "v1:sealed"]);
    await patch({ status: "active" });
    expect((await rows()).p.status).toBe("active");
  });
});

describe("GET /api/holdings", () => {
  const hold = (q: string) => holdingsRoute.GET(new Request(`http://x/api/holdings${q}`));
  it("400 for a missing or non-address wallet", async () => {
    expect((await hold("")).status).toBe(400);
    expect((await hold("?wallet=0x1234")).status).toBe(400);
  });
  it("returns raw holdings as strings, prices and investable total", async () => {
    const res = await hold(`?wallet=${W}`);
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.holdings.CELO).toBe("70000000000000000000");
    expect(b.prices).toEqual(PRICES);
    expect(b.totalUsd).toBeCloseTo(100);
    expect(b.celoFees).toEqual(toCeloFees(celoNeeds(5n * 10n ** 18n)));
  });
  it("still answers when the fee read fails: celoFees null, all CELO kept out of the total", async () => {
    vi.mocked(readRegistrationFee).mockRejectedValueOnce(new Error("stale feed"));
    const res = await hold(`?wallet=${W}`);
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.celoFees).toBeNull();
    expect(b.totalUsd).toBeCloseTo(70);
  });
});
