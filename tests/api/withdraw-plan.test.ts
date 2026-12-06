import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueAuthCookie } from "@/lib/auth";
import { PRESETS } from "@/lib/config";
import { freshDb } from "./pglite";

const state = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock("@/lib/db/client", () => ({ getRepo: () => state.repo }));
vi.mock("@/lib/chain/reads", async (orig) => ({
  ...(await orig<typeof import("@/lib/chain/reads")>()),
  // $100 investable: 40 USDT, $30 gold, $30 CELO + the 1 CELO fee reserve.
  readHoldings: vi.fn(async () => ({ USDT: 40_000_000n, XAUT0: 10_000n, CELO: 61n * 10n ** 18n })),
  readTwapPrices: vi.fn(async () => ({ USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 })),
  readGuardLimits: vi.fn(async () => ({ remainingNotionalUsd: 50, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 50, maxSwaps: 24 })),
  sizeByImpact: vi.fn(async (_p: string, amountIn: bigint, twapOut: (a: bigint) => bigint) => ({ amountIn, quote: twapOut(amountIn), withinLimit: true })),
  readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n), // fee 5 CELO → reserve at the 10 CELO floor
}));

const { readGuardLimits, readHoldings, readTwapPrices, sizeByImpact, readRegistrationFee, OracleUnavailableError } = await import("@/lib/chain/reads");
const { pathAsset } = await import("@/lib/chain/path");
const route = await import("@/app/api/withdraw-plan/route");
const W = "0x1111111111111111111111111111111111111111" as const;
const GUARD = "0x00000000000000000000000000000000000000aa";

beforeEach(async () => {
  const { repo } = await freshDb();
  state.repo = repo;
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("GUARD_ADDRESS", GUARD);
  await repo.createPortfolio(await repo.ensureUser(W), "balanced", PRESETS.balanced);
});
afterEach(() => { vi.unstubAllEnvs(); for (const f of [readHoldings, readGuardLimits, sizeByImpact]) vi.mocked(f).mockReset(); });

const get = (auth = true) => route.GET(new Request("http://x/api/withdraw-plan", { headers: auth ? { cookie: issueAuthCookie(W).split(";")[0] } : {} }));
const post = (body: unknown, auth = true) => route.POST(new Request("http://x/api/withdraw-plan", {
  method: "POST", headers: auth ? { cookie: issueAuthCookie(W).split(";")[0] } : {}, body: JSON.stringify(body),
}));

describe("POST /api/withdraw-plan", () => {
  it("401 without auth, 400 on a bad amount", async () => {
    expect((await post({ usd: 10 }, false)).status).toBe(401);
    expect((await post({ usd: -1 })).status).toBe(400);
    expect((await post({ usd: "10" })).status).toBe(400);
  });

  it("USDT on hand covers it: no sells, transfer the amount", async () => {
    const b = await (await post({ usd: 25 })).json();
    expect(b.sells).toEqual([]);
    expect(b.transferUsdtRaw).toBe("25000000");
    expect(b.guard).toBe(GUARD);
  });

  it("sells risk assets and never transfers more than held USDT + Σ minOut", async () => {
    const res = await post({ usd: 70 });
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.sells.length).toBeGreaterThan(0);
    const minOut = b.sells.reduce((s: bigint, c: { minOut: string }) => s + BigInt(c.minOut), 0n);
    expect(BigInt(b.transferUsdtRaw)).toBeLessThanOrEqual(40_000_000n + minOut);
    expect(BigInt(b.transferUsdtRaw)).toBeGreaterThan(65_000_000n);
  });

  it("GET 401 without auth, 200 with maxUsd, totalUsd, waiting", async () => {
    expect((await get(false)).status).toBe(401);
    const res = await get();
    expect(res.status).toBe(200);
    const b = await res.json();
    // USDT 40 + XAUT0 $30 + 51 investable CELO ($25.50); $50 allowance → quotes capped at 49.5.
    expect(b.totalUsd).toBeCloseTo(95.5, 2);
    expect(b.maxUsd).toBeCloseTo(40 + 49.5 * 0.99, 2);
    expect(b.waiting).toEqual([expect.objectContaining({ reason: "daily_limit" })]);
  });

  it("GET 503 when the oracle is down", async () => {
    vi.mocked(readTwapPrices).mockRejectedValueOnce(new OracleUnavailableError("down"));
    expect((await get()).status).toBe(503);
  });

  it("USDT-only wallet with no limits", async () => {
    vi.mocked(readHoldings).mockResolvedValue({ USDT: 40_000000n });
    vi.mocked(readGuardLimits).mockResolvedValue({ remainingNotionalUsd: 0, swapsLeft: 0, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 0 });
    expect((await (await get()).json()).maxUsd).toBe(40);
    const b = await (await post({ max: true })).json();
    expect(b.sells).toEqual([]);
    expect(b.transferUsdtRaw).toBe("40000000");
  });

  it("no guard limits set: one no_limits line, never a reset promise", async () => {
    vi.mocked(readGuardLimits).mockResolvedValue({ remainingNotionalUsd: 0, swapsLeft: 0, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 0 });
    const b = await (await get()).json();
    expect(b.maxUsd).toBe(40);
    expect(b.waiting).toEqual([{ usd: expect.closeTo(55.5, 2), reason: "no_limits" }]);
  });

  it("POST { max: true } transfers maxUsd", async () => {
    const { maxUsd } = await (await get()).json();
    const b = await (await post({ max: true })).json();
    expect(Math.abs(Number(BigInt(b.transferUsdtRaw)) - Math.round(maxUsd * 1e6))).toBeLessThanOrEqual(1);
  });

  it("POST over the maximum → 409 over_max with the new max", async () => {
    vi.mocked(readGuardLimits).mockResolvedValue({ remainingNotionalUsd: 5, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 5, maxSwaps: 24 });
    const res = await post({ usd: 70 });
    expect(res.status).toBe(409);
    const b = await res.json();
    expect(b.error).toBe("over_max");
    expect(b.maxUsd).toBeLessThan(70);
    expect(b.waiting.length).toBeGreaterThan(0);
  });

  it("an asset over the impact limit is left out and waits", async () => {
    vi.mocked(sizeByImpact).mockImplementation(async (p: `0x${string}`, amountIn: bigint, twapOut: (a: bigint) => bigint) =>
      ({ amountIn, quote: twapOut(amountIn), withinLimit: pathAsset(p) !== "XAUT0" }));
    expect((await (await get()).json()).waiting).toContainEqual(expect.objectContaining({ asset: "XAUT0", reason: "price_gap" }));
    const b = await (await post({ max: true })).json();
    expect(b.sells.map((c: { path: `0x${string}` }) => pathAsset(c.path))).not.toContain("XAUT0");
  });

  it("sells CELO above the reserve, and none when the fee read fails", async () => {
    const assets = async () => ((await (await post({ max: true })).json()).sells as { path: `0x${string}` }[]).map((c) => pathAsset(c.path));
    expect(await assets()).toContain("CELO");
    vi.mocked(readRegistrationFee).mockRejectedValueOnce(new Error("stale feed"));
    expect(await assets()).not.toContain("CELO");
  });

  it("never returns a sell under the guard minimum", async () => {
    for (const body of [{ usd: 41 }, { usd: 45 }, { max: true }]) {
      const b = await (await post(body)).json();
      for (const c of b.sells) expect(BigInt(c.minOut)).toBeGreaterThanOrEqual(1_000_000n);
    }
  });
});
