import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { createRepo, type Db } from "@/lib/db/repo";
import * as s from "@/lib/db/schema";

const W = "0x1111111111111111111111111111111111111111" as const;
const K = "0x2222222222222222222222222222222222222222" as const;
const t0 = new Date("2026-12-01T12:00:00Z");
const at = (secFromT0: number) => new Date(t0.getTime() + secFromT0 * 1000);

let db: Db & ReturnType<typeof drizzle<typeof s>>;
let repo: ReturnType<typeof createRepo>;

beforeEach(async () => {
  const pg = new PGlite();
  for (const f of readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort())
    for (const stmt of readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) await pg.exec(stmt);
  db = drizzle(pg, { schema: s }) as typeof db;
  repo = createRepo(db);
});

async function setup(exp = at(86400)) {
  const userId = await repo.ensureUser(W);
  const pid = await repo.createPortfolio(userId, "balanced", { USDT: 5000 });
  const sid = await repo.createPendingSession(W, K, "v1:xx");
  await repo.activateSession(W, K, exp, {});
  return { userId, pid, sid };
}
const runnable = async (now = t0) => (await repo.getRunnablePortfolios(now)).map((r) => r.portfolio.id);

describe("repo", () => {
  it("runnable happy path returns portfolio, session, user", async () => {
    const { pid, sid, userId } = await setup();
    const r = await repo.getRunnablePortfolios(t0);
    expect(r).toHaveLength(1);
    expect([r[0].portfolio.id, r[0].session.id, r[0].userId]).toEqual([pid, sid, userId]);
  });

  it("second lock returns false; works after expiry or unlock", async () => {
    const { pid } = await setup();
    expect(await repo.tryLockPortfolio(pid, 600, t0)).toBe(true);
    expect(await repo.tryLockPortfolio(pid, 600, at(1))).toBe(false);
    expect(await repo.tryLockPortfolio(pid, 600, at(601))).toBe(true);
    await repo.unlockPortfolio(pid);
    expect(await repo.tryLockPortfolio(pid, 600, at(602))).toBe(true);
  });

  it("concurrent locks: exactly one wins", async () => {
    const { pid } = await setup();
    const r = await Promise.all([1, 2, 3, 4].map(() => repo.tryLockPortfolio(pid, 600, t0)));
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it("pending trade blocks runnable until settled", async () => {
    const { pid } = await setup();
    const ids = await repo.insertPendingTrades(pid, [{ asset: "CELO", side: "buy", amountIn: 10n ** 30n, usd: 12.5 }], "drift");
    expect(await runnable()).toEqual([]);
    await repo.settleTrades(ids, { status: "ok", txHash: "0xab", amountsOut: [123n], feeUsd: 0.01 }, t0);
    expect(await runnable()).toEqual([]);
    expect(await runnable(at(3600))).toEqual([pid]);
    const [t] = await db.select().from(s.trades);
    expect([t.amountIn, t.amountOut, t.status]).toEqual([(10n ** 30n).toString(), "123", "ok"]);
  });

  it("revoked / invalid nulls secret and excludes", async () => {
    const { sid } = await setup();
    await repo.setSessionStatus(sid, "revoked");
    const [row] = await db.select().from(s.sessionKeys).where(eq(s.sessionKeys.id, sid));
    expect(row.secretEnc).toBeNull();
    expect(await runnable()).toEqual([]);
  });

  it("excludes expired sessions", async () => {
    const { pid } = await setup(at(1000));
    expect(await runnable(at(1000))).toEqual([]); // expires_at > now is strict
    expect(await runnable(at(999))).toEqual([pid]);

  });

  it("cooldown boundary and next_attempt_at", async () => {
    const { pid } = await setup(at(10 * 86400));
    await repo.markRebalanced(pid, t0);
    expect(await runnable(at(3599))).toEqual([]);
    expect(await runnable(at(3600))).toEqual([pid]);
    expect(await repo.scheduleRetry(pid, at(7200))).toBe(1);
    expect(await repo.scheduleRetry(pid, at(7200))).toBe(2);
    expect(await runnable(at(7199))).toEqual([]);
    expect(await runnable(at(7200))).toEqual([pid]);
    await repo.markRebalanced(pid, at(7200));
    const [p] = await db.select().from(s.portfolios);
    expect([p.failCount, p.nextAttemptAt]).toEqual([0, null]);
  });

  it("excludes paused portfolios", async () => {
    const { pid } = await setup();
    await db.update(s.portfolios).set({ status: "paused" }).where(eq(s.portfolios.id, pid));
    expect(await runnable()).toEqual([]);
  });

  it("new activation retires the older active session", async () => {
    const { sid } = await setup();
    const K2 = "0x3333333333333333333333333333333333333333" as const;
    await repo.createPendingSession(W, K2, "v1:yy");
    await repo.activateSession(W, K2, at(86400), {});
    const [old] = await db.select().from(s.sessionKeys).where(eq(s.sessionKeys.id, sid));
    expect([old.status, old.secretEnc]).toEqual(["revoked", null]);
    expect(await runnable()).toHaveLength(1);
  });

  it("gcPendingSessions deletes only old pending", async () => {
    await repo.createPendingSession(W, K, "v1:xx");
    expect(await repo.gcPendingSessions(new Date(0))).toBe(0);
    expect(await repo.gcPendingSessions(new Date(Date.now() + 1000))).toBe(1);
  });

  it("notifications", async () => {
    const { userId } = await setup();
    await repo.addNotification(userId, "hi");
    expect(await db.select().from(s.notifications)).toHaveLength(1);
  });

  it("expireSessions nulls secret of expired active sessions only", async () => {
    const { sid } = await setup(at(100));
    expect(await repo.expireSessions(at(99))).toBe(0);
    expect(await repo.expireSessions(at(100))).toBe(1);
    const [row] = await db.select().from(s.sessionKeys).where(eq(s.sessionKeys.id, sid));
    expect([row.status, row.secretEnc]).toEqual(["invalid", null]);
  });

  it("tryLock re-checks runnability", async () => {
    const { pid } = await setup(at(10 * 86400));
    expect(await repo.tryLockPortfolio(pid, 600, t0)).toBe(true);
    await repo.markRebalanced(pid, t0);
    await repo.unlockPortfolio(pid);
    expect(await repo.tryLockPortfolio(pid, 600, at(60))).toBe(false); // cooldown
    expect(await repo.tryLockPortfolio(pid, 600, at(3600))).toBe(true);
    await repo.unlockPortfolio(pid);
    await repo.scheduleRetry(pid, at(9000));
    expect(await repo.tryLockPortfolio(pid, 600, at(8000))).toBe(false);
    expect(await repo.tryLockPortfolio(pid, 600, at(9000))).toBe(true);
    await repo.unlockPortfolio(pid);
    await repo.insertPendingTrades(pid, [{ asset: "CELO", side: "buy", amountIn: 1n, usd: 1 }], "drift");
    expect(await repo.tryLockPortfolio(pid, 600, at(20000))).toBe(false);
  });

  it("tryLock false for paused portfolio or expired session", async () => {
    const { pid } = await setup(at(100));
    expect(await repo.tryLockPortfolio(pid, 600, at(100))).toBe(false);
    await db.update(s.portfolios).set({ status: "paused" }).where(eq(s.portfolios.id, pid));
    expect(await repo.tryLockPortfolio(pid, 600, t0)).toBe(false);
  });

  it("a worker holding an obsolete lease cannot reserve a batch or unlock its successor", async () => {
    const { pid, sid } = await setup();
    expect(await repo.tryLockPortfolio(pid, 600, t0)).toBe(true);
    expect(await repo.tryLockPortfolio(pid, 600, at(601))).toBe(true);
    const orders = [{ asset: "CELO", side: "buy", amountIn: 1n, usd: 1 }] as const;
    const old = { wallet: W, sessionId: sid, lockedUntil: at(600), preset: "balanced" };
    expect(await repo.insertPendingTrades(pid, [...orders], "initial", old)).toEqual([]);
    await repo.unlockPortfolio(pid, old.lockedUntil);
    expect(await repo.tryLockPortfolio(pid, 600, at(602))).toBe(false);
    const current = { ...old, lockedUntil: at(1201) };
    // Planned on another mix: the owner changed it while the worker read the chain.
    expect(await repo.insertPendingTrades(pid, [...orders], "initial", { ...current, preset: "growth" })).toEqual([]);
    expect(await repo.insertPendingTrades(pid, [...orders], "initial", current)).toHaveLength(1);
    expect(await repo.insertPendingTrades(pid, [...orders], "initial", current)).toEqual([]);
  });

  it("DB prevents two active sessions per wallet and two live portfolios per user", async () => {
    const { userId } = await setup();
    await expect(db.insert(s.sessionKeys).values({ walletAddress: W, address: "0x4", status: "active" })).rejects.toThrow();
    await expect(repo.createPortfolio(userId, "balanced", {})).rejects.toThrow();
    await db.update(s.portfolios).set({ status: "revoked" }).where(eq(s.portfolios.userId, userId));
    await repo.createPortfolio(userId, "balanced", {}); // allowed once the old one is revoked
  });

  it("settleTrades records fee once, tx hash on all", async () => {
    const { pid } = await setup();
    const o = { asset: "CELO", side: "buy", amountIn: 1n, usd: 1 } as const;
    const ids = await repo.insertPendingTrades(pid, [o, o], "drift");
    await repo.settleTrades(ids, { status: "ok", txHash: "0xab", feeUsd: 0.5 }, t0);
    const rows = await db.select().from(s.trades);
    expect(rows.map((r) => r.txHash)).toEqual(["0xab", "0xab"]);
    expect(rows.map((r) => r.feeUsd).sort()).toEqual([0.5, null]);
  });

  it("lastRebalance counts confirmed batches and returns the newest, ignoring failed and pending legs", async () => {
    expect(await repo.lastRebalance()).toBeNull();
    const { pid } = await setup();
    const o = { asset: "XAUT0", side: "sell", amountIn: 1n, usd: 1 } as const;
    const batch = async (tx: string | null, when: Date, status: "ok" | "failed" | null) => {
      const ids = await repo.insertPendingTrades(pid, [o, o], "drift");
      await db.update(s.trades).set({ createdAt: when }).where(inArray(s.trades.id, ids));
      if (status) await repo.settleTrades(ids, status === "ok" ? { status, txHash: tx! } : { status, error: "x" }, when);
    };
    await batch("0x01", at(0), "ok");
    await batch("0x02", at(60), "ok");
    await batch(null, at(120), "failed");
    await batch(null, at(180), null);
    expect(await repo.lastRebalance()).toEqual({ count: 2, txHash: "0x02", at: at(60) });
  });

  it("pending batches survive downtime with stable leg order until receipt settlement", async () => {
    const { pid } = await setup();
    const o = { asset: "CELO" as const, side: "buy" as const, amountIn: 1n, usd: 1 };
    const [oldA, oldB] = await repo.insertPendingTrades(pid, [o, o], "drift");
    const [fresh] = await repo.insertPendingTrades(pid, [o], "drift");
    const [done] = await repo.insertPendingTrades(pid, [o], "drift");
    await repo.settleTrades([done], { status: "ok", txHash: "0x1" }, t0);
    await db.update(s.trades).set({ createdAt: at(-2000) }).where(inArray(s.trades.id, [oldA, oldB, done]));
    await db.update(s.trades).set({ createdAt: at(-100) }).where(eq(s.trades.id, fresh));

    const batches = await repo.getPendingAttempts(at(-900));
    expect(batches).toHaveLength(1);
    expect(batches[0].legs.map(t => t.id)).toEqual([oldA, oldB]);
    expect(await runnable()).toEqual([]);
    await repo.recordSubmission([oldA, oldB], { callsId: "0x123" });
    const [batch] = await repo.getPendingAttempts(at(-900));
    expect(batch.callsId).toBe("0x123");
    expect(batch.legs.every(t => t.status === "pending")).toBe(true);
  });

  it("blocks a replacement portfolio for the same wallet until the old batch is resolved", async () => {
    const { pid, userId } = await setup();
    await repo.insertPendingTrades(pid, [{ asset: "CELO", side: "buy", amountIn: 1n, usd: 1 }], "drift");
    await repo.updatePortfolio(pid, { status: "revoked" });
    const next = await repo.createPortfolio(userId, "balanced", {});
    expect(await runnable()).toEqual([]);
    expect(await repo.tryLockPortfolio(next, 600, t0)).toBe(false);
  });

  it("two receipts for the same attempt commit its result and notification once", async () => {
    const { pid, userId } = await setup();
    const ids = await repo.insertPendingTrades(pid, [{ asset: "CELO", side: "buy", amountIn: 1n, usd: 1 }], "initial");
    const settle = () => repo.settleTrades(ids, { status: "ok", txHash: "0xabc", amountsOut: [3n], feeUsd: 0.1 }, t0, { userId, body: "confirmed" });
    expect((await Promise.all([settle(), settle()])).sort()).toEqual([false, true]);
    expect(await db.select().from(s.notifications)).toHaveLength(1);
    expect((await db.select().from(s.portfolios))[0].lastRebalanceAt).toEqual(t0);
  });

  it("rolls back settlement of every leg if the portfolio update fails", async () => {
    const { pid } = await setup();
    const o = { asset: "CELO", side: "buy", amountIn: 1n, usd: 1 } as const;
    const ids = await repo.insertPendingTrades(pid, [o,o], "drift");
    await db.execute(sql.raw("alter table portfolios add constraint inject_fail check (last_rebalance_at is null)"));
    await expect(repo.settleTrades(ids, { status: "ok", txHash: "0xabc", amountsOut: [2n,3n], feeUsd: 0.1 }, t0)).rejects.toThrow();
    expect((await db.select().from(s.trades)).map(r=>r.status)).toEqual(["pending","pending"]);
  });
});
