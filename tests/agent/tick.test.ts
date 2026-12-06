import { describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";
import { seal } from "@/lib/crypto/sealed";
import { OracleUnavailableError } from "@/lib/chain/reads";
import { encodePath } from "@/lib/chain/path";
import { PRESETS, ROUTES, TOKENS, type AssetId } from "@/lib/config";
import { runTick, type TickDeps } from "@/lib/agent/tick";
import type { PendingAttempt } from "@/lib/db/repo";
import { freshDb } from "../api/pglite";
import * as schema from "@/lib/db/schema";
import type { ExecResult, GuardCall } from "@/lib/altana/server";

const KEY = randomBytes(32).toString("base64");
const SECRET = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const SESSION_ADDR = privateKeyToAccount(SECRET).address.toLowerCase();
const NOW = new Date("2026-12-01T12:00:00Z");
const DEADLINE = BigInt(NOW.getTime() / 1000 + 600);
const SELL_XAUT = encodePath(ROUTES.XAUT0.sell.tokens, ROUTES.XAUT0.sell.fees);
const BUY_CELO = encodePath(ROUTES.CELO.buy.tokens, ROUTES.CELO.buy.fees);

function row(n: number) {
  const wallet = `0x${String(n).repeat(40)}`;
  return {
    userId: `u${n}`,
    portfolio: { id: `p${n}`, userId: `u${n}`, preset: "balanced", targets: { USDT: 4000, XAUT0: 3000, CELO: 3000 }, status: "active", lastRebalanceAt: new Date("2026-11-01T00:00:00Z"), nextAttemptAt: null, failCount: 0, lockedUntil: null, createdAt: NOW },
    session: { id: `s${n}`, portfolioId: null, walletAddress: wallet, address: SESSION_ADDR, secretEnc: seal(SECRET, KEY, SESSION_ADDR), expiresAt: new Date("2026-12-20T00:00:00Z"), caps: [{ token: "0x471EcE3750Da237f93B8E339c536989b8978a438", limit: "1000000000000000000", period: "day" }], status: "active", createdAt: NOW },
  };
}

// $100 all in XAUt0 at $4000 (+ exactly the 1 CELO fee reserve) → sell $70 XAUt0, buy $30 CELO.
const HOLDINGS = { USDT: 0n, XAUT0: 25_000n, CELO: 10n ** 18n };
const PRICES = { USDT: 1, XAUT0: 4000, CELO: 0.5 };

function deps(over: { rows?: ReturnType<typeof row>[]; exec?: () => Promise<ExecResult>; sim?: () => Promise<{ ok: true } | { ok: false; code: string }>; failCount?: number } = {}) {
  const repo = {
    expireSessions: vi.fn(async () => 0),
    getPendingAttempts: vi.fn(async (): Promise<PendingAttempt[]> => []),
    recordSubmission: vi.fn(async () => {}),
    markReviewAlerted: vi.fn(async () => {}),
    getRunnablePortfolios: vi.fn(async () => over.rows ?? [row(1)]),
    tryLockPortfolio: vi.fn(async () => true),
    unlockPortfolio: vi.fn(async () => {}),
    insertPendingTrades: vi.fn(async (_p: string, orders: unknown[]) => orders.map((_, i) => `t${i}`)),
    settleTrades: vi.fn(async () => true),
    markRebalanced: vi.fn(async () => {}),
    scheduleRetry: vi.fn(async () => over.failCount ?? 1),
    setSessionStatus: vi.fn(async () => {}),
    addNotification: vi.fn(async () => {}),
  };
  const reads = {
    readHoldings: vi.fn<(w: string) => Promise<typeof HOLDINGS>>(async () => ({ ...HOLDINGS })),
    readTwapPrices: vi.fn(async () => ({ ...PRICES })),
    readGuardLimits: vi.fn(async () => ({ remainingNotionalUsd: 1000, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 1000, maxSwaps: 24 })),
    readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n), // fee 5 CELO → reserve at the 10 CELO floor
    // Sells come back quartered (impact), buys as asked; quote = TWAP output (no impact).
    sizeByImpact: vi.fn(async (path: `0x${string}`, a: bigint, twapOut: (x: bigint) => bigint) => {
      const amountIn = path === SELL_XAUT ? a / 4n : a;
      return { amountIn, quote: twapOut(amountIn), withinLimit: true };
    }),
  };
  const exec = vi.fn(over.exec ?? (async (): Promise<ExecResult> => ({ status: "ok", txHash: "0xabc", amountsOut: [17_400_000n, 34_000_000_000_000_000_000n], feeUsd: 0.01 })));
  const simulate = vi.fn(over.sim ?? (async () => ({ ok: true }) as const));
  const alert = vi.fn(async () => {});
  const d = { repo, reads, exec, simulate, alert, now: () => NOW, env: { paused: false, minTradeUsd: 2, sessionEncKey: KEY } } as unknown as TickDeps;
  return { d, repo, reads, exec, simulate, alert };
}

describe("runTick", () => {
  it("AGENT_PAUSED expires secrets and returns [] without reading chain or sending", async () => {
    const t = deps();
    t.d.env.paused = true;
    expect(await runTick(t.d)).toEqual([]);
    expect(t.repo.getRunnablePortfolios).not.toHaveBeenCalled();
    expect(t.repo.expireSessions).toHaveBeenCalledWith(NOW);
    expect(t.exec).not.toHaveBeenCalled();
    expect(t.reads.readHoldings).not.toHaveBeenCalled();
  });

  it("drift: simulate, pending trades, one exec with sells before buys funded by sell minOut, settle, mark, notify", async () => {
    const t = deps();
    expect(await runTick(t.d)).toEqual([{ portfolioId: "p1", outcome: "traded", detail: "0xabc" }]);
    expect(t.repo.expireSessions).toHaveBeenCalledWith(NOW);
    expect(t.repo.tryLockPortfolio).toHaveBeenCalledWith("p1", 600, NOW);

    // sell 17500 raw quartered → 4375 raw = 17.5 USDT quote; minOut = quote * 9900 / 10000
    const sellMinOut = (17_500_000n * 9900n) / 10000n;
    // buy wanted 30 USDT but only Σ sell minOut (wallet holds 0 USDT) minus the 0.05 USDT relay-fee buffer
    // is available → fundBuys scales it down
    const buyIn = sellMinOut - 50_000n;
    const buyQuote = buyIn * 2n * 10n ** 12n; // CELO at $0.5
    const calls: GuardCall[] = [
      { path: SELL_XAUT, amountIn: 4_375n, minOut: sellMinOut, deadline: DEADLINE },
      { path: BUY_CELO, amountIn: buyIn, minOut: (buyQuote * 9900n) / 10000n, deadline: DEADLINE },
    ];
    expect(t.simulate).toHaveBeenCalledWith("0x1111111111111111111111111111111111111111", calls);
    expect(t.exec).toHaveBeenCalledTimes(1);
    expect(t.exec.mock.calls[0]).toEqual([expect.objectContaining({
      sessionSecret: SECRET, wallet: "0x1111111111111111111111111111111111111111", sessionAddress: SESSION_ADDR, calls,
      expiry: Date.parse("2026-12-20T00:00:00Z") / 1000,
      caps: [{ token: "0x471EcE3750Da237f93B8E339c536989b8978a438", limit: 10n ** 18n, period: "day" }],
    })]);
    const [pid, orders, reason, claim] = t.repo.insertPendingTrades.mock.calls[0] as unknown as [string, { asset: AssetId; side: string; amountIn: bigint }[], string, { preset: string }];
    expect([pid, reason, claim.preset]).toEqual(["p1", "drift", "balanced"]); // a mix change before the claim skips the batch
    expect(orders.map((o) => [o.asset, o.side, o.amountIn])).toEqual([["XAUT0", "sell", 4_375n], ["CELO", "buy", buyIn]]);
    expect(t.simulate.mock.invocationCallOrder[0]).toBeLessThan(t.repo.insertPendingTrades.mock.invocationCallOrder[0]);
    expect(t.repo.insertPendingTrades.mock.invocationCallOrder[0]).toBeLessThan(t.exec.mock.invocationCallOrder[0]);
    expect(t.repo.settleTrades).toHaveBeenCalledWith(["t0", "t1"], expect.objectContaining({ status: "ok", txHash: "0xabc" }), NOW, expect.objectContaining({ userId: "u1" }));
    expect(t.repo.unlockPortfolio).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 600_000));
  });

  it("locked portfolio → locked, no reads, no exec, no unlock of someone else's lock", async () => {
    const t = deps();
    t.repo.tryLockPortfolio.mockResolvedValue(false);
    expect(await runTick(t.d)).toEqual([{ portfolioId: "p1", outcome: "locked" }]);
    expect(t.reads.readHoldings).not.toHaveBeenCalled();
    expect(t.exec).not.toHaveBeenCalled();
    expect(t.repo.unlockPortfolio).not.toHaveBeenCalled();
  });

  it("OracleUnavailableError → oracle_unavailable, scheduleRetry, no exec", async () => {
    const t = deps();
    t.reads.readTwapPrices.mockRejectedValue(new OracleUnavailableError("observe failed"));
    const r = await runTick(t.d);
    expect(r[0].outcome).toBe("oracle_unavailable");
    expect(t.repo.scheduleRetry).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 3600_000));
    expect(t.exec).not.toHaveBeenCalled();
    expect(t.repo.unlockPortfolio).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 600_000));
  });

  it("simulation fails with PriceDeviation → retry_scheduled, session untouched, nothing inserted or sent", async () => {
    const t = deps({ sim: async () => ({ ok: false, code: "PriceDeviation" }) });
    expect(await runTick(t.d)).toEqual([{ portfolioId: "p1", outcome: "retry_scheduled", detail: "PriceDeviation" }]);
    expect(t.repo.scheduleRetry).toHaveBeenCalledTimes(1);
    expect(t.repo.setSessionStatus).not.toHaveBeenCalled();
    expect(t.repo.insertPendingTrades).not.toHaveBeenCalled();
    expect(t.exec).not.toHaveBeenCalled();
  });

  it("exec transient → trades failed, retry, session untouched; no alert at fail_count 3", async () => {
    const t = deps({ exec: async () => ({ status: "failed", kind: "transient", code: "spend_limit_exceeded" }), failCount: 3 });
    expect(await runTick(t.d)).toEqual([{ portfolioId: "p1", outcome: "retry_scheduled", detail: "spend_limit_exceeded" }]);
    expect(t.repo.settleTrades).toHaveBeenCalledWith(["t0", "t1"], { status: "failed", error: "spend_limit_exceeded" }, NOW);
    expect(t.repo.scheduleRetry).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 3600_000));
    expect(t.repo.setSessionStatus).not.toHaveBeenCalled();
    expect(t.repo.markRebalanced).not.toHaveBeenCalled();
    expect(t.alert).not.toHaveBeenCalled();
  });

  it("fail_count > 3 alerts the team", async () => {
    const t = deps({ exec: async () => ({ status: "failed", kind: "transient", code: "OLD" }), failCount: 4 });
    await runTick(t.d);
    expect(t.alert).toHaveBeenCalledTimes(1);
    expect(t.alert.mock.calls[0]).toEqual([expect.stringContaining("p1")]);
  });

  it("exec session_invalid → session invalid, one notification, no retry", async () => {
    const t = deps({ exec: async () => ({ status: "failed", kind: "session_invalid", code: "call_not_permitted" }) });
    expect((await runTick(t.d))[0].outcome).toBe("session_invalid");
    expect(t.repo.settleTrades).toHaveBeenCalledWith(["t0", "t1"], { status: "failed", error: "call_not_permitted" }, NOW);
    expect(t.repo.setSessionStatus).toHaveBeenCalledWith("s1", "invalid");
    expect(t.repo.addNotification).toHaveBeenCalledTimes(1);
    expect(t.repo.scheduleRetry).not.toHaveBeenCalled();
  });

  it.each([
    ["limits not set", { remainingNotionalUsd: 0, swapsLeft: 24, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 24 }],
    ["no notional left", { remainingNotionalUsd: 0, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 0, maxSwaps: 24 }],
    ["no swaps left", { remainingNotionalUsd: 100, swapsLeft: 0, limitsSet: true, dailyNotionalUsd: 100, maxSwaps: 24 }],
  ])("%s → skipped, no exec", async (_n, limits) => {
    const t = deps();
    t.reads.readGuardLimits.mockResolvedValue(limits);
    expect((await runTick(t.d))[0].outcome).toBe("skipped");
    expect(t.simulate).not.toHaveBeenCalled();
    expect(t.exec).not.toHaveBeenCalled();
  });

  it("orders beyond swapsLeft are dropped, sells first", async () => {
    const t = deps();
    t.reads.readGuardLimits.mockResolvedValue({ remainingNotionalUsd: 1000, swapsLeft: 1, limitsSet: true, dailyNotionalUsd: 1000, maxSwaps: 24 });
    await runTick(t.d);
    expect((t.exec.mock.calls[0] as unknown as [{ calls: GuardCall[] }])[0].calls.map((c) => c.path)).toEqual([SELL_XAUT]);
  });

  it("orders whose impact stays over the limit are dropped", async () => {
    const t = deps();
    t.reads.sizeByImpact.mockImplementation(async (_p, a, twapOut) => ({ amountIn: a, quote: twapOut(a), withinLimit: false }));
    expect((await runTick(t.d))[0]).toMatchObject({ outcome: "skipped" });
    expect(t.exec).not.toHaveBeenCalled();
  });

  it("an exception in one portfolio → error + alert + unlock; the others still run", async () => {
    const t = deps({ rows: [row(1), row(2)] });
    t.reads.readHoldings.mockImplementation(async (w: string) => {
      if (w.startsWith("0x1")) throw new Error("boom");
      return { ...HOLDINGS };
    });
    const r = await runTick(t.d);
    expect(r).toEqual([{ portfolioId: "p1", outcome: "error", detail: "boom" }, { portfolioId: "p2", outcome: "traded", detail: "0xabc" }]);
    expect(t.alert).toHaveBeenCalledWith(expect.stringContaining("p1"));
    expect(t.repo.unlockPortfolio).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 600_000));
    expect(t.repo.unlockPortfolio).toHaveBeenCalledWith("p2", new Date(NOW.getTime() + 600_000));
  });

  it("keeps the batch blocked if submission throws after writing pending legs", async () => {
    const t = deps({ exec: async () => { throw new Error("connection lost"); } });
    expect((await runTick(t.d))[0].outcome).toBe("error");
    expect(t.repo.settleTrades).not.toHaveBeenCalled();
    expect(t.repo.scheduleRetry).not.toHaveBeenCalled();
  });

  it("never puts the session secret in the report or alerts", async () => {
    const t = deps({ rows: [row(1)] });
    t.reads.readHoldings.mockRejectedValue(new Error("boom"));
    const r = JSON.stringify(await runTick(t.d)) + JSON.stringify(t.alert.mock.calls);
    expect(r).not.toContain(SECRET.slice(2));
  });

  it("persists a relay reference, blocks a second send and settles a later receipt once", async () => {
    const { db, repo } = await freshDb();
    const wallet = "0x1111111111111111111111111111111111111111";
    const session = row(1).session;
    const start = new Date();
    const expiry = new Date(start.getTime() + 86_400_000);
    const userId = await repo.ensureUser(wallet);
    const pid = await repo.createPortfolio(userId, "balanced", row(1).portfolio.targets);
    await repo.createPendingSession(wallet, SESSION_ADDR as `0x${string}`, session.secretEnc);
    await repo.activateSession(wallet, SESSION_ADDR as `0x${string}`, expiry, session.caps);
    const { d } = deps();
    d.repo = repo;
    d.now = () => start;
    const send = vi.fn<TickDeps["exec"]>(async args => {
      await args.onSubmitted!({ callsId: "0x01" });
      throw new Error("worker lost connection after relay acceptance");
    });
    d.exec = send;
    const reconcile = vi.fn<TickDeps["reconcile"]>()
      .mockResolvedValueOnce({ status: "pending", callsId: "0x01", code: "awaiting_hash" })
      .mockResolvedValueOnce({ status: "ok", txHash: "0xabc", amountsOut: [2n, 3n], feeUsd: 0.01 });
    d.reconcile = reconcile;
    expect((await runTick(d))[0].outcome).toBe("error");
    const next = new Date(start.getTime() + 20 * 60_000);
    d.now = () => next;
    expect(await repo.tryLockPortfolio(pid, 600, next)).toBe(false);
    expect(await runTick(d)).toEqual([]);
    expect(await runTick(d)).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledTimes(2);
    const trades = await db.select().from(schema.trades).orderBy(schema.trades.legIndex);
    expect(trades).toHaveLength(2);
    expect(new Set(trades.map(t => t.attemptId)).size).toBe(1);
    expect(trades.map(t => [t.status, t.txHash, t.amountOut, t.feeUsd])).toEqual([
      ["ok", "0xabc", "2", 0.01], ["ok", "0xabc", "3", null],
    ]);
    expect((await db.select().from(schema.portfolios))[0].lastRebalanceAt).toEqual(next);
    const [notice] = await db.select().from(schema.notifications);
    expect(notice.body).toContain("Sold gold (XAUt0)");
    expect(notice.body).toContain("Bought CELO");
  }, 20_000);

  it("skips a v1 wallet (no limits on the current guard) quietly: no send, no alert, no retry", async () => {
    const t = deps();
    t.reads.readGuardLimits.mockResolvedValueOnce({ remainingNotionalUsd: 0, swapsLeft: 0, limitsSet: false, dailyNotionalUsd: 0, maxSwaps: 24 });
    expect(await runTick(t.d)).toEqual([{ portfolioId: "p1", outcome: "skipped", detail: "guard_limits" }]);
    expect(t.exec).not.toHaveBeenCalled();
    expect(t.alert).not.toHaveBeenCalled();
    expect(t.repo.scheduleRetry).not.toHaveBeenCalled();
  });

  it("never sells more CELO than the session's CELO cap allows (cap minus the fee allowance)", async () => {
    const r = row(1);
    const rows = [{ ...r, portfolio: { ...r.portfolio, targets: PRESETS.balanced },
      session: { ...r.session, caps: [{ token: TOKENS.CELO.address, limit: (21n * 10n ** 18n).toString(), period: "day" }] } }];
    const t = deps({ rows: rows as unknown as ReturnType<typeof row>[] });
    // 50 USDT + 80 CELO: 70 CELO above the kept 10, but the grant only allowed 21 - 1 = 20 CELO a day.
    t.reads.readHoldings.mockResolvedValueOnce({ USDT: 50_000_000n, XAUT0: 0n, CELO: 80n * 10n ** 18n });
    t.reads.readTwapPrices.mockResolvedValueOnce({ ...PRICES, WBTC: 100000, WETH: 3000 } as typeof PRICES);
    await runTick(t.d);
    const orders = t.repo.insertPendingTrades.mock.calls[0][1] as { asset: string; side: string; amountIn: bigint }[];
    const celoSold = orders.filter((o) => o.asset === "CELO" && o.side === "sell").reduce((s, o) => s + o.amountIn, 0n);
    expect(celoSold).toBeGreaterThan(0n);
    expect(celoSold).toBeLessThanOrEqual(20n * 10n ** 18n);
  });

  it("reads Altana's fee once per tick, and not at all when paused or with nothing to run", async () => {
    const paused = deps();
    paused.d.env.paused = true;
    await runTick(paused.d);
    expect(paused.reads.readRegistrationFee).not.toHaveBeenCalled();
    const idle = deps({ rows: [] });
    await runTick(idle.d);
    expect(idle.reads.readRegistrationFee).not.toHaveBeenCalled();
    const two = deps({ rows: [row(1), row(2)] });
    await runTick(two.d);
    expect(two.reads.readRegistrationFee).toHaveBeenCalledTimes(1);
  });

  const celoRows = () => {
    const r = row(1);
    return [{ ...r, portfolio: { ...r.portfolio, targets: PRESETS.balanced },
      session: { ...r.session, caps: [{ token: TOKENS.CELO.address, limit: (21n * 10n ** 18n).toString(), period: "day" }] } }] as unknown as ReturnType<typeof row>[];
  };
  const celoSoldBy = (t: ReturnType<typeof deps>) => (t.repo.insertPendingTrades.mock.calls[0][1] as { asset: string; side: string; amountIn: bigint }[])
    .filter((o) => o.asset === "CELO" && o.side === "sell").reduce((s, o) => s + o.amountIn, 0n);

  it("keeps the live reserve: an 11 CELO fee keeps 17 CELO", async () => {
    const t = deps({ rows: celoRows() });
    t.reads.readRegistrationFee.mockResolvedValueOnce(11n * 10n ** 18n);
    t.reads.readHoldings.mockResolvedValueOnce({ USDT: 50_000_000n, XAUT0: 0n, CELO: 30n * 10n ** 18n });
    t.reads.readTwapPrices.mockResolvedValueOnce({ ...PRICES, WBTC: 100000, WETH: 3000 } as typeof PRICES);
    await runTick(t.d);
    expect(celoSoldBy(t)).toBeGreaterThan(0n);
    expect(celoSoldBy(t)).toBeLessThanOrEqual(13n * 10n ** 18n); // 30 - 17; the cap alone would allow 20
  });

  it("fee read fails → trades the other assets, sells no CELO, no retry and no alert", async () => {
    const t = deps({ rows: celoRows() });
    t.reads.readRegistrationFee.mockRejectedValueOnce(new Error("stale feed"));
    t.reads.readHoldings.mockResolvedValueOnce({ USDT: 50_000_000n, XAUT0: 0n, CELO: 80n * 10n ** 18n });
    t.reads.readTwapPrices.mockResolvedValueOnce({ ...PRICES, WBTC: 100000, WETH: 3000 } as typeof PRICES);
    await runTick(t.d);
    expect(t.repo.insertPendingTrades).toHaveBeenCalled();
    expect(celoSoldBy(t)).toBe(0n);
    expect(t.repo.scheduleRetry).not.toHaveBeenCalled();
    expect(t.alert).not.toHaveBeenCalled();
  });

  it("reconciles pending WBTC and WETH legs", async () => {
    const t = deps({ rows: [] });
    const leg = (i: number, asset: string, side: "buy" | "sell") => ({ id: `l${i}`, asset, side, amountIn: "1000000", usd: 1, reason: "drift", createdAt: NOW, error: null });
    t.repo.getPendingAttempts.mockResolvedValueOnce([{ id: "a1", wallet: "0x1111111111111111111111111111111111111111", portfolioId: "p1", userId: "u1", legacy: false,
      callsId: "0x01", legs: [leg(0, "WBTC", "sell"), leg(1, "WETH", "buy")] } as unknown as PendingAttempt]);
    const reconcile = vi.fn<TickDeps["reconcile"]>(async () => ({ status: "ok", txHash: "0xabc", amountsOut: [1n, 2n], feeUsd: 0.01 }));
    t.d.reconcile = reconcile;
    await runTick(t.d);
    expect(t.alert).not.toHaveBeenCalled();
    expect(reconcile.mock.calls[0][1].map((l) => l.tokenIn)).toEqual([TOKENS.WBTC.address, TOKENS.USDT.address]);
    expect(t.repo.settleTrades).toHaveBeenCalledWith(["l0", "l1"], expect.objectContaining({ status: "ok" }), NOW, expect.anything());
  });

  it("no stale trades → no alert", async () => {
    const t = deps();
    await runTick(t.d);
    expect(t.alert).not.toHaveBeenCalled();
  });

  it("stops starting portfolios 45 s after tick start (time_budget)", async () => {
    const t = deps({ rows: [row(1), row(2), row(3)] });
    const times = [NOW, NOW, new Date(NOW.getTime() + 44_999), new Date(NOW.getTime() + 45_000)];
    t.d.now = () => times.shift() ?? new Date(NOW.getTime() + 60_000);
    const r = await runTick(t.d);
    expect(r.map((x) => [x.portfolioId, x.outcome, x.detail])).toEqual([
      ["p1", "traded", "0xabc"], ["p2", "traded", "0xabc"], ["p3", "skipped", "time_budget"],
    ]);
    expect(t.repo.tryLockPortfolio).toHaveBeenCalledTimes(2);
  });

  it("ok exec then a failing settleTrades leaves rows pending (never failed) and alerts", async () => {
    const t = deps();
    t.repo.settleTrades.mockRejectedValue(new Error("db down"));
    expect((await runTick(t.d))[0]).toEqual({ portfolioId: "p1", outcome: "error", detail: "db down" });
    expect(t.repo.settleTrades).toHaveBeenCalledTimes(1);
    expect(t.repo.settleTrades.mock.calls[0]).toEqual([["t0", "t1"], expect.objectContaining({ status: "ok" }), NOW, expect.any(Object)]);
    expect(t.repo.scheduleRetry).not.toHaveBeenCalled();
    expect(t.alert).toHaveBeenCalledWith(expect.stringContaining("pending"));
    expect(t.repo.unlockPortfolio).toHaveBeenCalledWith("p1", new Date(NOW.getTime() + 600_000));
  });
});
