import { and, desc, eq, gte, inArray, isNull, lt, lte, notExists, or, sql, gt } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Order } from "@/lib/rebalance/plan";
import * as s from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof s>;
export type RunnablePortfolio = { portfolio: typeof s.portfolios.$inferSelect; session: typeof s.sessionKeys.$inferSelect; userId: string };

export const COOLDOWN_SEC = 3600;
const lc = (a: string) => a.toLowerCase();

type Transaction = <T>(work: (tx: Db) => Promise<T>) => Promise<T>;

export function createRepo(db: Db, transaction: Transaction = work => db.transaction(work)) {
  async function ensureUser(wallet: `0x${string}`, conn = db): Promise<string> {
    const [u] = await conn.insert(s.users).values({ walletAddress: lc(wallet) })
      .onConflictDoUpdate({ target: s.users.walletAddress, set: { walletAddress: lc(wallet) } }).returning({ id: s.users.id });
    return u.id;
  }

  async function createPortfolio(userId: string, preset: string, targets: unknown, conn = db): Promise<string> {
    const [p] = await conn.insert(s.portfolios).values({ userId, preset, targets }).returning({ id: s.portfolios.id });
    return p.id;
  }

  return {
    ensureUser,
    createPortfolio,

    // `grant` = the caps/expiry the browser will grant; activation copies them from this row.
    async createPendingSession(wallet: `0x${string}`, address: `0x${string}`, secretEnc: string, grant?: { caps: unknown; expiresAt: Date; publicKey?: string }): Promise<string> {
      const [r] = await db.insert(s.sessionKeys).values({ walletAddress: lc(wallet), address: lc(address), secretEnc, ...grant })
        .returning({ id: s.sessionKeys.id });
      return r.id;
    },

    async countSessionsSince(wallet: `0x${string}`, since: Date): Promise<number> {
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.sessionKeys)
        .where(and(eq(s.sessionKeys.walletAddress, lc(wallet)), gte(s.sessionKeys.createdAt, since)));
      return r.n;
    },

    async getPendingSession(wallet: `0x${string}`, address: `0x${string}`) {
      const [r] = await db.select().from(s.sessionKeys)
        .where(and(eq(s.sessionKeys.walletAddress, lc(wallet)), eq(s.sessionKeys.address, lc(address)), eq(s.sessionKeys.status, "pending")));
      return r;
    },

    async getActiveSession(wallet: `0x${string}`) {
      const [r] = await db.select().from(s.sessionKeys).where(and(eq(s.sessionKeys.walletAddress, lc(wallet)), eq(s.sessionKeys.status, "active")));
      return r;
    },

    /** The wallet's active or paused portfolio (at most one, by unique index). */
    async getLivePortfolio(wallet: `0x${string}`) {
      const [r] = await db.select({ portfolio: s.portfolios }).from(s.portfolios)
        .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
        .where(and(eq(s.users.walletAddress, lc(wallet)), inArray(s.portfolios.status, ["active", "paused"])));
      return r?.portfolio;
    },

    async updatePortfolio(id: string, set: { preset?: string; targets?: unknown; status?: "active" | "paused" | "revoked" }): Promise<void> {
      await db.update(s.portfolios).set(set).where(eq(s.portfolios.id, id));
    },

    async recentTrades(portfolioId: string, limit = 50) {
      return db.select().from(s.trades).where(eq(s.trades.portfolioId, portfolioId)).orderBy(desc(s.trades.createdAt)).limit(limit);
    },

    async activateSession(wallet: `0x${string}`, address: `0x${string}`, expiresAt: Date, caps: unknown,
      setup?: { preset: string; targets: unknown }) {
      const w = lc(wallet);
      return transaction(async tx => {
        // Serialize both the first enrollment and later renewals for this wallet.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${w}, 0))`);
        const [pending] = await tx.select({ id: s.sessionKeys.id }).from(s.sessionKeys)
          .where(and(eq(s.sessionKeys.walletAddress, w), eq(s.sessionKeys.address, lc(address)), eq(s.sessionKeys.status, "pending")))
          .for("update");
        if (!pending) return { error: "no pending session", status: 404 } as const;
        const [live] = await tx.select({ id: s.portfolios.id }).from(s.portfolios)
          .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
          .where(and(eq(s.users.walletAddress, w), inArray(s.portfolios.status, ["active", "paused"]))).for("update");
        if (setup && live) return { error: "portfolio already exists", status: 409 } as const;
        if (!setup && !live) return { error: "preset required", status: 400 } as const;
        const portfolioId = live?.id ?? await createPortfolio(await ensureUser(wallet, tx), setup!.preset, setup!.targets, tx);
        await tx.update(s.sessionKeys).set({ status: "revoked", secretEnc: null })
          .where(and(eq(s.sessionKeys.walletAddress, w), eq(s.sessionKeys.status, "active")));
        await tx.update(s.sessionKeys).set({ status: "active", portfolioId, expiresAt, caps }).where(eq(s.sessionKeys.id, pending.id));
        return { portfolioId };
      });
    },

    // Spec 6.1.6: expired sessions lose their secret.
    async expireSessions(now: Date): Promise<number> {
      const rows = await db.update(s.sessionKeys).set({ status: "invalid", secretEnc: null })
        .where(and(eq(s.sessionKeys.status, "active"), lte(s.sessionKeys.expiresAt, now))).returning({ id: s.sessionKeys.id });
      return rows.length;
    },

    async setSessionStatus(sessionId: string, status: "invalid" | "revoked"): Promise<void> {
      await db.update(s.sessionKeys).set({ status, secretEnc: null }).where(eq(s.sessionKeys.id, sessionId));
    },

    async gcPendingSessions(olderThan: Date): Promise<number> {
      const rows = await db.delete(s.sessionKeys)
        .where(and(eq(s.sessionKeys.status, "pending"), lt(s.sessionKeys.createdAt, olderThan))).returning({ id: s.sessionKeys.id });
      return rows.length;
    },

    // Session is matched to the portfolio by wallet (session rows exist before the portfolio does).
    async getRunnablePortfolios(now: Date): Promise<RunnablePortfolio[]> {
      const cooled = new Date(now.getTime() - COOLDOWN_SEC * 1000);
      const rows = await db.select({ portfolio: s.portfolios, session: s.sessionKeys, userId: s.users.id })
        .from(s.portfolios)
        .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
        .innerJoin(s.sessionKeys, and(eq(s.sessionKeys.walletAddress, s.users.walletAddress), eq(s.sessionKeys.status, "active"), gt(s.sessionKeys.expiresAt, now)))
        .where(and(
          eq(s.portfolios.status, "active"),
          or(isNull(s.portfolios.lastRebalanceAt), lte(s.portfolios.lastRebalanceAt, cooled)),
          or(isNull(s.portfolios.nextAttemptAt), lte(s.portfolios.nextAttemptAt, now)),
          notExists(db.select({ x: sql`1` }).from(s.trades).where(and(eq(s.trades.portfolioId, s.portfolios.id), eq(s.trades.status, "pending")))),
        ));
      return rows;
    },

    // One atomic statement (Neon HTTP has no interactive transactions): lock condition + full runnability re-check.
    async tryLockPortfolio(id: string, ttlSec: number, now: Date): Promise<boolean> {
      const cooled = new Date(now.getTime() - COOLDOWN_SEC * 1000);
      const rows = await db.update(s.portfolios).set({ lockedUntil: new Date(now.getTime() + ttlSec * 1000) })
        .where(and(
          eq(s.portfolios.id, id),
          or(isNull(s.portfolios.lockedUntil), lt(s.portfolios.lockedUntil, now)),
          eq(s.portfolios.status, "active"),
          or(isNull(s.portfolios.lastRebalanceAt), lte(s.portfolios.lastRebalanceAt, cooled)),
          or(isNull(s.portfolios.nextAttemptAt), lte(s.portfolios.nextAttemptAt, now)),
          sql`not exists (select 1 from trades where trades.portfolio_id = portfolios.id and trades.status = 'pending')`,
          sql`exists (select 1 from session_keys sk join users u on u.wallet_address = sk.wallet_address
                      where u.id = portfolios.user_id and sk.status = 'active' and sk.expires_at > ${now.toISOString()}::timestamptz)`,
        ))
        .returning({ id: s.portfolios.id });
      return rows.length === 1;
    },

    async unlockPortfolio(id: string): Promise<void> {
      await db.update(s.portfolios).set({ lockedUntil: null }).where(eq(s.portfolios.id, id));
    },

    async insertPendingTrades(portfolioId: string, orders: Order[], reason: string): Promise<string[]> {
      if (!orders.length) return [];
      const rows = await db.insert(s.trades).values(orders.map((o) => ({
        portfolioId, asset: o.asset, side: o.side, amountIn: o.amountIn.toString(), usd: o.usd, reason,
      }))).returning({ id: s.trades.id });
      return rows.map((r) => r.id);
    },

    // `ids` must be in insert order (amountsOut aligns by index). The tx fee is recorded once, on the first row.
    async settleTrades(ids: string[], r: { status: "ok" | "failed"; txHash?: string; amountsOut?: bigint[]; feeUsd?: number; error?: string }): Promise<void> {
      for (const [i, id] of ids.entries()) {
        await db.update(s.trades).set({
          status: r.status, txHash: r.txHash ?? null, amountOut: r.amountsOut?.[i]?.toString() ?? null,
          feeUsd: i === 0 ? (r.feeUsd ?? null) : null, error: r.error ?? null,
        }).where(eq(s.trades.id, id));
      }
    },

    // Trades left pending by a killed tick (spec 6.3: no unresolved pending trade) would block the portfolio forever.
    async settleStalePending(olderThan: Date): Promise<{ portfolioId: string; ids: string[] }[]> {
      const rows = await db.update(s.trades).set({ status: "failed", error: "unresolved" })
        .where(and(eq(s.trades.status, "pending"), lt(s.trades.createdAt, olderThan)))
        .returning({ id: s.trades.id, portfolioId: s.trades.portfolioId });
      const by = new Map<string, string[]>();
      for (const r of rows) by.set(r.portfolioId, [...(by.get(r.portfolioId) ?? []), r.id]);
      return [...by].map(([portfolioId, ids]) => ({ portfolioId, ids }));
    },

    async markRebalanced(portfolioId: string, at: Date): Promise<void> {
      await db.update(s.portfolios).set({ lastRebalanceAt: at, failCount: 0, nextAttemptAt: null }).where(eq(s.portfolios.id, portfolioId));
    },

    async scheduleRetry(portfolioId: string, at: Date): Promise<number> {
      const [r] = await db.update(s.portfolios).set({ nextAttemptAt: at, failCount: sql`${s.portfolios.failCount} + 1` })
        .where(eq(s.portfolios.id, portfolioId)).returning({ n: s.portfolios.failCount });
      return r.n;
    },

    async addNotification(userId: string, body: string): Promise<void> {
      await db.insert(s.notifications).values({ userId, body });
    },
  };
}

export type Repo = ReturnType<typeof createRepo>;
