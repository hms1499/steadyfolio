import type { executeOrders, reconcileOrders, simulateCalls } from "@/lib/altana/server";
import { capsFromJson } from "@/lib/altana/session";
import { OracleUnavailableError, type readGuardLimits, type readHoldings, type readRegistrationFee, type readTwapPrices, type sizeByImpact } from "@/lib/chain/reads";
import { CELO_FEE_RESERVE, ROUTES, RULES, TOKENS, type Targets } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import { dueAt } from "./due";
import { sizeOrder } from "./size";
import type { PendingAttempt, Repo, RunnablePortfolio } from "@/lib/db/repo";
import { fundBuys, planRebalance, type Order } from "@/lib/rebalance/plan";
import { celoNeeds, keepOf, type CeloNeeds } from "@/lib/rebalance/fees";
import { investable, maxDriftBps, weightsBps, type Prices } from "@/lib/rebalance/weights";
import { sessionInvalidMessage, tradeMessage } from "@/lib/notify/messages";

type Hex = `0x${string}`;

export type TickDeps = {
  repo: Pick<Repo, "expireSessions" | "getPendingAttempts" | "recordSubmission" | "markReviewAlerted" | "getRunnablePortfolios" | "tryLockPortfolio" | "unlockPortfolio" | "insertPendingTrades"
    | "settleTrades" | "scheduleRetry" | "setSessionStatus" | "addNotification">;
  reads: { readHoldings: typeof readHoldings; readTwapPrices: typeof readTwapPrices; readGuardLimits: typeof readGuardLimits; sizeByImpact: typeof sizeByImpact; readRegistrationFee: typeof readRegistrationFee };
  exec: typeof executeOrders;
  simulate: typeof simulateCalls;
  reconcile: typeof reconcileOrders;
  alert: (text: string) => Promise<void>;
  now: () => Date;
  onStarted?: (delayMs: number) => void;
  env: { paused: boolean; minTradeUsd: number; sessionEncKey: string };
};
export type TickReport = {
  portfolioId: string;
  outcome: "traded" | "pending" | "skipped" | "locked" | "oracle_unavailable" | "session_invalid" | "retry_scheduled" | "error";
  detail?: string;
}[];
type Entry = TickReport[number];

const LOCK_TTL_SEC = 600;
const DEADLINE_SEC = 600;
const CONCURRENCY = 4;
const MAX_FAILS_BEFORE_ALERT = 3;
const FEE_BUFFER_USDT = 50_000n; // 0.05 USDT; measured relay fees are ~0.007–0.015 USDT (spike 2.1)
const START_BUDGET_MS = 45_000; // R24: no new portfolio after this, so started ones finish within maxDuration 300
// Alert on unresolved submissions after the original invocation and lease have expired.
const STALE_PENDING_SEC = LOCK_TTL_SEC + 300;

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200);

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

async function runOne(d: TickDeps, r: RunnablePortfolio, now: Date, needs: CeloNeeds | null): Promise<Entry> {
  const id = r.portfolio.id;
  const retryAt = new Date(now.getTime() + RULES.retrySec * 1000);
  const wallet = r.session.walletAddress as Hex;
  const lockedUntil = new Date(now.getTime() + LOCK_TTL_SEC * 1000);
  let locked = false;
  let pendingIds: string[] = [];

  const retry = async (outcome: Entry["outcome"], code: string): Promise<Entry> => {
    const n = await d.repo.scheduleRetry(id, retryAt);
    if (n > MAX_FAILS_BEFORE_ALERT) await d.alert(`Portfolio ${id} failed ${n} times in a row: ${code}`);
    return { portfolioId: id, outcome, detail: code };
  };

  try {
    if (!(await d.repo.tryLockPortfolio(id, LOCK_TTL_SEC, now))) return { portfolioId: id, outcome: "locked" };
    locked = true;
    const p = r.portfolio;
    d.onStarted?.(Math.max(0, now.getTime() - dueAt(p)));

    const held = await d.reads.readHoldings(wallet);
    const holdings = investable(held, keepOf(needs, held.CELO ?? 0n)); // fee unknown: keep all CELO, trade the rest
    // CELO is sell-only and its daily cap was sized at grant: never plan a CELO sell the session cannot pay.
    const celoCap = capsFromJson(r.session.caps).find(c => c.token?.toLowerCase() === TOKENS.CELO.address.toLowerCase())?.limit ?? 0n;
    const celoSellable = celoCap > CELO_FEE_RESERVE ? celoCap - CELO_FEE_RESERVE : 0n;
    if ((holdings.CELO ?? 0n) > celoSellable) holdings.CELO = celoSellable;
    let prices: Prices;
    try {
      prices = await d.reads.readTwapPrices();
    } catch (e) {
      if (e instanceof OracleUnavailableError) return await retry("oracle_unavailable", firstLine(e));
      throw e;
    }
    const limits = await d.reads.readGuardLimits(wallet);
    if (!limits.limitsSet || limits.remainingNotionalUsd <= 0 || limits.swapsLeft <= 0)
      return { portfolioId: id, outcome: "skipped", detail: "guard_limits" };

    const plan = planRebalance({
      holdings, prices, targets: r.portfolio.targets as Targets, lastRebalanceAt: r.portfolio.lastRebalanceAt, now,
      remainingNotionalUsd: limits.remainingNotionalUsd, minTradeUsd: d.env.minTradeUsd,
    });
    if (plan.action === "skip") return { portfolioId: id, outcome: "skipped", detail: plan.reason };

    const deadline = BigInt(Math.floor(now.getTime() / 1000) + DEADLINE_SEC);
    const size = (o: Order) => sizeOrder(o, { prices, deadline, minTradeUsd: d.env.minTradeUsd, sizeByImpact: d.reads.sizeByImpact });
    const sized = async (os: Order[]) => {
      const out = [];
      for (const o of os) { const s = await size(o); if (s) out.push(s); } // sequential within a wallet
      return out;
    };

    const sells = (await sized(plan.orders.filter((o) => o.side === "sell"))).slice(0, limits.swapsLeft);
    // The relay fee is paid in USDT from the same balance: keep a buffer so the last buy's pull can't fall short.
    const usdtGross = (holdings.USDT ?? 0n) + sells.reduce((s, x) => s + x.call.minOut, 0n);
    const usdtAvailable = usdtGross > FEE_BUFFER_USDT ? usdtGross - FEE_BUFFER_USDT : 0n;
    const funded = fundBuys(plan.orders.filter((o) => o.side === "buy"), usdtAvailable, d.env.minTradeUsd);
    const buys = (await sized(funded)).slice(0, limits.swapsLeft - sells.length);
    const legs = [...sells, ...buys];
    if (legs.length === 0) return { portfolioId: id, outcome: "skipped", detail: "impact" };
    const calls = legs.map((l) => l.call);
    const orders = legs.map((l) => l.order);

    const sim = await d.simulate(wallet, calls);
    if (!sim.ok) return await retry("retry_scheduled", sim.code);

    const sessionSecret = unseal(r.session.secretEnc ?? "", d.env.sessionEncKey, r.session.address.toLowerCase()) as Hex;
    pendingIds = await d.repo.insertPendingTrades(id, orders, plan.reason, { wallet, sessionId: r.session.id, lockedUntil, preset: r.portfolio.preset });
    if (!pendingIds.length) return { portfolioId: id, outcome: "skipped", detail: "claim_changed" };
    const res = await d.exec({
      sessionSecret, wallet, sessionAddress: r.session.address as Hex, calls,
      expiry: r.session.expiresAt ? Math.floor(r.session.expiresAt.getTime() / 1000) : undefined,
      caps: capsFromJson(r.session.caps),
      onSubmitted: ref => d.repo.recordSubmission(pendingIds, ref),
    });
    if (res.status === "pending") {
      return { portfolioId: id, outcome: "pending", detail: res.code };
    }
    if (res.status === "ok") {
      const driftBps = plan.reason === "drift" ? maxDriftBps(weightsBps(holdings, prices), r.portfolio.targets as Targets) : undefined;
      const body = tradeMessage({ orders, reason: plan.reason, driftBps, txHash: res.txHash, feeUsd: res.feeUsd });
      await d.repo.settleTrades(pendingIds, res, now, { userId: r.userId, body });
      return { portfolioId: id, outcome: "traded", detail: res.txHash };
    }
    await d.repo.settleTrades(pendingIds, { status: "failed", error: res.code }, now);
    if (res.kind === "session_invalid") {
      await d.repo.setSessionStatus(r.session.id, "invalid"); // also deletes the secret
      await d.repo.addNotification(r.userId, sessionInvalidMessage());
      return { portfolioId: id, outcome: "session_invalid", detail: res.code };
    }
    return await retry("retry_scheduled", res.code);
  } catch (e) {
    const detail = firstLine(e);
    if (pendingIds.length) {
      await d.alert(`Check pending trades on portfolio ${id}: ${pendingIds.join(", ")}`).catch(() => {});
      return { portfolioId: id, outcome: "error", detail };
    }
    if (locked) await d.repo.scheduleRetry(id, retryAt).catch(() => {});
    await d.alert(`Tick error on portfolio ${id}: ${detail}`).catch(() => {});
    return { portfolioId: id, outcome: "error", detail };
  } finally {
    if (locked) await d.repo.unlockPortfolio(id, lockedUntil).catch(() => {});
  }
}

async function recoverAttempt(d: TickDeps, batch: PendingAttempt, now: Date) {
  const ids = batch.legs.map(leg => leg.id);
  if (!batch.legacy && (batch.callsId || batch.txHash)) {
    const orders = batch.legs.map((leg): Order => {
      if (!Object.hasOwn(ROUTES, leg.asset)) throw new Error("unknown trade asset");
      return { asset: leg.asset as Order["asset"], side: leg.side, amountIn: BigInt(leg.amountIn), usd: leg.usd };
    });
    const expected = orders.map(o => ({
      amountIn: o.amountIn,
      tokenIn: TOKENS[o.side === "buy" ? "USDT" : o.asset].address,
      tokenOut: TOKENS[o.side === "buy" ? o.asset : "USDT"].address,
    }));
    const res = await d.reconcile(batch.wallet, expected, { callsId: batch.callsId, txHash: batch.txHash });
    if (res.status === "ok") {
      const reason = batch.legs[0].reason === "initial" ? "initial" : "drift";
      const body = tradeMessage({ orders, reason, txHash: res.txHash, feeUsd: res.feeUsd });
      await d.repo.settleTrades(ids, res, now, { userId: batch.userId, body });
      return;
    }
    if (res.status === "pending" && res.txHash && res.txHash !== batch.txHash) {
      await d.repo.recordSubmission(ids, { txHash: res.txHash });
    }
  }
  if (batch.legs[0].createdAt.getTime() <= now.getTime() - STALE_PENDING_SEC * 1000 && batch.legs[0].error !== "needs_review") {
    await d.alert(`Unresolved attempt ${batch.id} on portfolio ${batch.portfolioId}; verify relay and guard receipts before retrying.`);
    await d.repo.markReviewAlerted(ids);
  }
}

/** One agent tick (spec 6.3). Wallets run with bounded concurrency; each wallet's work is sequential. */
export async function runTick(d: TickDeps): Promise<TickReport> {
  const start = d.now();
  await d.repo.expireSessions(start);
  if (d.env.paused) return [];
  const pending = await d.repo.getPendingAttempts(new Date(start.getTime() - 60_000));
  await pool(pending, CONCURRENCY, async batch => {
    if (d.now().getTime() - start.getTime() >= START_BUDGET_MS) return;
    try {
      await recoverAttempt(d, batch, start);
    } catch {
      await d.alert(`Reconciliation failed for attempt ${batch.id}; the wallet remains blocked.`).catch(() => {});
    }
  });
  const rows = await d.repo.getRunnablePortfolios(start);
  // One fee read per tick; a failed read (e.g. a stale CELO/USD feed) only stops CELO sells, never the run.
  const needs = rows.length ? celoNeeds(await d.reads.readRegistrationFee().catch(() => null)) : null;
  return pool(rows, CONCURRENCY, async (r) => {
    const now = d.now();
    if (now.getTime() - start.getTime() >= START_BUDGET_MS) return { portfolioId: r.portfolio.id, outcome: "skipped", detail: "time_budget" };
    return runOne(d, r, now, needs);
  });
}
