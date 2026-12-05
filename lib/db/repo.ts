import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql, gt } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Order } from "@/lib/rebalance/plan";
import * as s from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof s>;
export type RunnablePortfolio = { portfolio: typeof s.portfolios.$inferSelect; session: typeof s.sessionKeys.$inferSelect; userId: string };

export type Submission = { callsId?: `0x${string}`; txHash?: `0x${string}` };
export type PendingAttempt = Submission & {
  id: string; wallet: `0x${string}`; portfolioId: string; userId: string; legacy: boolean;
  legs: (typeof s.trades.$inferSelect)[];
};

// Also blocks a replacement portfolio on the same wallet while an older batch is unresolved.
const noPendingForWallet = sql`not exists (
  select 1 from trades t join portfolios owner on owner.id = t.portfolio_id
  where owner.user_id = portfolios.user_id and t.status = 'pending'
)`;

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
    async createPendingSession(wallet: `0x${string}`, address: `0x${string}`, secretEnc: string, grant?: { caps: unknown; expiresAt: Date; publicKey?: string; setup?: NonNullable<typeof s.sessionKeys.$inferSelect.setup> }): Promise<string> {
      const [r] = await db.insert(s.sessionKeys).values({ walletAddress: lc(wallet), address: lc(address), secretEnc, ...grant })
        .returning({ id: s.sessionKeys.id });
      return r.id;
    },

    async getSetup(wallet: string, id: string) {
      const [row] = await db.select().from(s.sessionKeys)
        .where(and(eq(s.sessionKeys.walletAddress, lc(wallet)), eq(s.sessionKeys.id, id)));
      return row?.setup ? row : undefined;
    },

    async closeSetup(id: string, finished: boolean) {
      const pending = and(eq(s.sessionKeys.id, id), eq(s.sessionKeys.status, "pending"));
      const changed = finished
        ? await db.update(s.sessionKeys).set({ status: "revoked", secretEnc: null }).where(and(pending,
            sql`setup->>'closing' = 'true'`)).returning({ id: s.sessionKeys.id })
        : await db.update(s.sessionKeys).set({ setup: sql`setup || '{"closing":true}'::jsonb` })
            .where(pending).returning({ id: s.sessionKeys.id });
      return changed.length === 1;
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

    /** The wallet's active or paused portfolio (at most oby unique index). */
    async getLivePortfolio(wallet: `0x${string}`) {
      const [r] = await db.select({ portfolio: s.portfolios }).from(s.portfolios)
        .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
        .where(and(eq(s.users.walletAddress, lc(wallet)), inArray(s.portfolios.status, ["active", "paused"])));
      return r?.portfolio;
    },

    /** The wallet's newest portfolio of any status: a stopped owner still sees balances and activity. */
    async getLastPortfolio(wallet: `0x${string}`) {
      const [r] = await db.select({ portfolio: s.portfolios }).from(s.portfolios)
        .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
        .where(eq(s.users.walletAddress, lc(wallet))).orderBy(desc(s.portfolios.createdAt)).limit(1);
      return r?.portfolio;
    },

    async updatePortfolio(id: string, set: { preset?: string; targets?: unknown; status?: "active" | "paused" | "revoked" }): Promise<void> {
      await db.update(s.portfolios).set(set).where(eq(s.portfolios.id, id));
    },

    /** Network fees of every confirmed trade of this portfolio, in USD. */
    async feesUsd(portfolioId: string): Promise<number> {
      const [r] = await db.select({ sum: sql<number>`coalesce(sum(${s.trades.feeUsd}), 0)::float8` }).from(s.trades)
        .where(and(eq(s.trades.portfolioId, portfolioId), eq(s.trades.status, "ok")));
      return Number(r.sum);
    },

    async recentTrades(portfolioId: string, limit = 50) {
      return db.select().from(s.trades).where(eq(s.trades.portfolioId, portfolioId)).orderBy(desc(s.trades.createdAt)).limit(limit);
    },

    /** Public proof of life for the landing page: confirmed batches across all wallets, and the newest one. */
    async lastRebalance(): Promise<{ count: number; txHash: string; at: Date } | null> {
      const ok = and(eq(s.trades.status, "ok"), sql`${s.trades.txHash} is not null`);
      const [last] = await db.select({ txHash: s.trades.txHash, at: s.trades.createdAt }).from(s.trades).where(ok).orderBy(desc(s.trades.createdAt)).limit(1);
      if (!last) return null;
      const [{ count }] = await db.select({ count: sql<number>`count(distinct ${s.trades.txHash})::int` }).from(s.trades).where(ok);
      return { count, txHash: last.txHash!, at: last.at };
    },

    async recentNotifications(userId: string, limit = 20) {
      return db.select({ id: s.notifications.id, body: s.notifications.body, createdAt: s.notifications.createdAt })
        .from(s.notifications).where(eq(s.notifications.userId, userId)).orderBy(desc(s.notifications.createdAt)).limit(limit);
    },

    async activateSession(wallet: `0x${string}`, address: `0x${string}`, expiresAt: Date, caps: unknown,
      setup?: { preset: string; targets: unknown }) {
      const w = lc(wallet);
      return transaction(async tx => {
        // Serialize both the first enrollment and later renewals for this wallet.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${w}, 0))`);
        const [pending] = await tx.select({ id: s.sessionKeys.id, setup: s.sessionKeys.setup, secret: s.sessionKeys.secretEnc }).from(s.sessionKeys)
          .where(and(eq(s.sessionKeys.walletAddress, w), eq(s.sessionKeys.address, lc(address)), eq(s.sessionKeys.status, "pending")))
          .for("update");
        if (!pending) return { error: "no pending session", status: 404 } as const;
        if (pending.setup?.closing || !pending.secret) return { error: "setup closed", status: 409 } as const;
        if (pending.setup && pending.setup.preset !== setup?.preset) return { error: "setup preset changed", status: 409 } as const;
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
      // Retain public recovery details so the owner can clear allowances even after expiry.
      await db.update(s.sessionKeys).set({ secretEnc: null }).where(and(eq(s.sessionKeys.status, "pending"),
        sql`setup is not null and secret_enc is not null`, lte(s.sessionKeys.expiresAt, new Date())));

      const rows = await db.delete(s.sessionKeys)
        .where(and(eq(s.sessionKeys.status, "pending"), isNull(s.sessionKeys.setup), lt(s.sessionKeys.createdAt, olderThan))).returning({ id: s.sessionKeys.id });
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
          noPendingForWallet,
        ));
      return rows;
    },

    // One atomic statement (Neon HTTP has no interactive transactions): lock condition + full runnability re-check.
    async tryLockPortfolio(id: string, ttlSec: number, now: Date): Promise<boolean> {
      const cooled = new Date(now.getTime() - COOLDOWN_SEC * 1000);
      const rows = await db.update(s.portfolios).set({ lastCheckedAt: now, lockedUntil: new Date(now.getTime() + ttlSec * 1000) })
        .where(and(
          eq(s.portfolios.id, id),
          or(isNull(s.portfolios.lockedUntil), lt(s.portfolios.lockedUntil, now)),
          eq(s.portfolios.status, "active"),
          or(isNull(s.portfolios.lastRebalanceAt), lte(s.portfolios.lastRebalanceAt, cooled)),
          or(isNull(s.portfolios.nextAttemptAt), lte(s.portfolios.nextAttemptAt, now)),
          noPendingForWallet,
          sql`exists (select 1 from session_keys sk join users u on u.wallet_address = sk.wallet_address
                      where u.id = portfolios.user_id and sk.status = 'active' and sk.expires_at > ${now.toISOString()}::timestamptz)`,
        ))
        .returning({ id: s.portfolios.id });
      return rows.length === 1;
    },

    async unlockPortfolio(id: string, lockedUntil?: Date): Promise<void> {
      await db.update(s.portfolios).set({ lockedUntil: null }).where(and(eq(s.portfolios.id, id),
        lockedUntil && eq(s.portfolios.lockedUntil, lockedUntil)));
    },

    async insertPendingTrades(portfolioId: string, orders: Order[], reason: string,
      claim?: { wallet: string; sessionId: string; lockedUntil: Date; preset: string }): Promise<string[]> {
      if (!orders.length) return [];
      const attemptId = crypto.randomUUID();
      const legs = orders.map((o, legIndex) => ({
        id: crypto.randomUUID(), attemptId, legIndex, portfolioId, asset: o.asset,
        side: o.side, amountIn: o.amountIn.toString(), usd: o.usd, reason,
      }));
      const insert = async (conn: Db) => {
        await conn.insert(s.trades).values(legs);
        return legs.map(leg => leg.id);
      };
      if (!claim) return insert(db);
      return transaction(async tx => {
        // Enrollment may replace a portfolio/session while its worker waits on RPC.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lc(claim.wallet)}, 0))`);
        const [owner] = await tx.select({ id: s.portfolios.id }).from(s.portfolios)
          .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
          .innerJoin(s.sessionKeys, eq(s.sessionKeys.walletAddress, s.users.walletAddress))
          // Same status and mix the worker planned with: a pause or mix change before the claim skips the batch.
          .where(and(eq(s.portfolios.id, portfolioId), eq(s.portfolios.status, "active"), eq(s.portfolios.preset, claim.preset),
            eq(s.users.walletAddress, lc(claim.wallet)), eq(s.sessionKeys.id, claim.sessionId),
            eq(s.sessionKeys.status, "active"), eq(s.portfolios.lockedUntil, claim.lockedUntil), noPendingForWallet))
          .for("update", { of: s.portfolios });
        return owner ? insert(tx) : [];
      });
    },

    async recordSubmission(ids: string[], ref: Submission) {
      if (!ref.callsId && !ref.txHash) return;
      await db.update(s.trades).set({ callsId: ref.callsId, txHash: ref.txHash })
        .where(and(inArray(s.trades.id, ids), eq(s.trades.status, "pending")));
    },

    async getPendingAttempts(olderThan: Date): Promise<PendingAttempt[]> {
      const rows = await db.select({ trade: s.trades, wallet: s.users.walletAddress, userId: s.users.id })
        .from(s.trades).innerJoin(s.portfolios, eq(s.trades.portfolioId, s.portfolios.id))
        .innerJoin(s.users, eq(s.users.id, s.portfolios.userId))
        .where(and(eq(s.trades.status, "pending"), lt(s.trades.createdAt, olderThan)))
        .orderBy(s.trades.createdAt, s.trades.legIndex, s.trades.id);
      const batches = new Map<string, PendingAttempt>();
      for (const { trade, userId, wallet } of rows) {
        const id = trade.attemptId ?? trade.id;
        let batch = batches.get(id);
        if (!batch) {
          batch = { id, userId, wallet: wallet as `0x${string}`, portfolioId: trade.portfolioId,
            legacy: !trade.attemptId, callsId: (trade.callsId ?? undefined) as Submission["callsId"],
            txHash: (trade.txHash ?? undefined) as Submission["txHash"], legs: [] };
          batches.set(id, batch);
        }
        batch.legs.push(trade);
      }
      return [...batches.values()];
    },

    async markReviewAlerted(ids: string[]) {
      await db.update(s.trades).set({ error: "needs_review" })
        .where(and(inArray(s.trades.id, ids), eq(s.trades.status, "pending")));
    },

    async settleTrades(ids: string[], r: { status: "ok" | "failed"; txHash?: string; amountsOut?: bigint[]; feeUsd?: number; error?: string },
      at: Date, notice?: { userId: string; body: string }): Promise<boolean> {
      return transaction(async tx => {
        const rows = await tx.select({ id: s.trades.id, portfolioId: s.trades.portfolioId }).from(s.trades)
          .where(and(inArray(s.trades.id, ids), eq(s.trades.status, "pending"))).orderBy(s.trades.id).for("update");
        if (!rows.length) return false; // Another tick already committed this result.
        if (rows.length !== ids.length) throw new Error("incomplete pending batch");
        for (const [i, id] of ids.entries()) {
          await tx.update(s.trades).set({
            status: r.status, txHash: r.txHash, amountOut: r.amountsOut?.[i]?.toString() ?? null,
            feeUsd: i === 0 ? (r.feeUsd ?? null) : null, error: r.error ?? null,
          }).where(eq(s.trades.id, id));
        }
        const changes = r.status === "ok"
          ? { lastRebalanceAt: at, failCount: 0, nextAttemptAt: null }
          : { nextAttemptAt: new Date(at.getTime() + COOLDOWN_SEC * 1000) };
        await tx.update(s.portfolios).set(changes).where(eq(s.portfolios.id, rows[0].portfolioId));
        if (notice) await tx.insert(s.notifications).values(notice);
        return true;
      });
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
