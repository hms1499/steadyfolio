import type { executeOrders, simulateCalls } from "@/lib/altana/server";
import { capsFromJson } from "@/lib/altana/session";
import { OracleUnavailableError, type readGuardLimits, type readHoldings, type readTwapPrices, type sizeByImpact } from "@/lib/chain/reads";
import { RULES, type Targets } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import { sizeOrder } from "./size";
import type { Repo, RunnablePortfolio } from "@/lib/db/repo";
import { fundBuys, planRebalance, type Order } from "@/lib/rebalance/plan";
import { investable, maxDriftBps, weightsBps, type Prices } from "@/lib/rebalance/weights";
import { sessionInvalidMessage, tradeMessage } from "@/lib/notify/messages";

type Hex = `0x${string}`;

export type TickDeps = {
  repo: Pick<Repo, "expireSessions" | "settleStalePending" | "getRunnablePortfolios" | "tryLockPortfolio" | "unlockPortfolio" | "insertPendingTrades"
    | "settleTrades" | "markRebalanced" | "scheduleRetry" | "setSessionStatus" | "addNotification">;
  reads: { readHoldings: typeof readHoldings; readTwapPrices: typeof readTwapPrices; readGuardLimits: typeof readGuardLimits; sizeByImpact: typeof sizeByImpact };
  exec: typeof executeOrders;
  simulate: typeof simulateCalls;
  alert: (text: string) => Promise<void>;
  now: () => Date;
  env: { paused: boolean; minTradeUsd: number; sessionEncKey: string };
};
export type TickReport = {
  portfolioId: string;
  outcome: "traded" | "skipped" | "locked" | "oracle_unavailable" | "session_invalid" | "retry_scheduled" | "error";
  detail?: string;
}[];
type Entry = TickReport[number];

const LOCK_TTL_SEC = 600;
const DEADLINE_SEC = 600;
const CONCURRENCY = 4;
const MAX_FAILS_BEFORE_ALERT = 3;
const FEE_BUFFER_USDT = 50_000n; // 0.05 USDT; measured relay fees are ~0.007–0.015 USDT (spike 2.1)
const START_BUDGET_MS = 45_000; // R24: no new portfolio after this, so started ones finish within maxDuration 300
// A pending row older than lock TTL + maxDuration can only come from a killed tick.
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

async function runOne(d: TickDeps, r: RunnablePortfolio, now: Date): Promise<Entry> {
  const id = r.portfolio.id;
  const retryAt = new Date(now.getTime() + RULES.retrySec * 1000);
  const wallet = r.session.walletAddress as Hex;
  let locked = false;
  let pendingIds: string[] = []; // trade rows inserted, no exec result yet
  let sent = false;

  const retry = async (outcome: Entry["outcome"], code: string): Promise<Entry> => {
    const n = await d.repo.scheduleRetry(id, retryAt);
    if (n > MAX_FAILS_BEFORE_ALERT) await d.alert(`Portfolio ${id} failed ${n} times in a row: ${code}`);
    return { portfolioId: id, outcome, detail: code };
  };

  try {
    if (!(await d.repo.tryLockPortfolio(id, LOCK_TTL_SEC, now))) return { portfolioId: id, outcome: "locked" };
    locked = true;

    const holdings = investable(await d.reads.readHoldings(wallet));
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
    pendingIds = await d.repo.insertPendingTrades(id, orders, plan.reason);
    const res = await d.exec({
      sessionSecret, wallet, sessionAddress: r.session.address as Hex, calls,
      expiry: r.session.expiresAt ? Math.floor(r.session.expiresAt.getTime() / 1000) : undefined,
      caps: capsFromJson(r.session.caps),
    });
    const ids = pendingIds;
    pendingIds = []; // a result exists: never re-settle these as "failed" below
    sent = true;

    if (res.status === "ok") {
      await d.repo.settleTrades(ids, { status: "ok", txHash: res.txHash, amountsOut: res.amountsOut, feeUsd: res.feeUsd });
      await d.repo.markRebalanced(id, now);
      const driftBps = plan.reason === "drift" ? maxDriftBps(weightsBps(holdings, prices), r.portfolio.targets as Targets) : undefined;
      await d.repo.addNotification(r.userId, tradeMessage({ orders, reason: plan.reason, driftBps, txHash: res.txHash, feeUsd: res.feeUsd }));
      return { portfolioId: id, outcome: "traded", detail: res.txHash };
    }
    await d.repo.settleTrades(ids, { status: "failed", error: res.code });
    if (res.kind === "session_invalid") {
      await d.repo.setSessionStatus(r.session.id, "invalid"); // also deletes the secret
      await d.repo.addNotification(r.userId, sessionInvalidMessage());
      return { portfolioId: id, outcome: "session_invalid", detail: res.code };
    }
    return await retry("retry_scheduled", res.code);
  } catch (e) {
    const detail = firstLine(e);
    // After exec returned, rows we could not settle stay pending (the swap may have landed); the stale sweep fails them later.
    if (sent) {
      await d.alert(`Tick error on portfolio ${id} after execute; trades may be left pending: ${detail}`).catch(() => {});
      return { portfolioId: id, outcome: "error", detail };
    }
    if (pendingIds.length) await d.repo.settleTrades(pendingIds, { status: "failed", error: detail }).catch(() => {});
    if (locked) await d.repo.scheduleRetry(id, retryAt).catch(() => {});
    await d.alert(`Tick error on portfolio ${id}: ${detail}`).catch(() => {});
    return { portfolioId: id, outcome: "error", detail };
  } finally {
    if (locked) await d.repo.unlockPortfolio(id).catch(() => {});
  }
}

/** One agent tick (spec 6.3). Wallets run with bounded concurrency; each wallet's work is sequential. */
export async function runTick(d: TickDeps): Promise<TickReport> {
  if (d.env.paused) return [];
  const start = d.now();
  await d.repo.expireSessions(start);
  const stale = await d.repo.settleStalePending(new Date(start.getTime() - STALE_PENDING_SEC * 1000));
  if (stale.length)
    await d.alert(`Settled unresolved pending trades as failed: ${stale.map((x) => `${x.portfolioId} [${x.ids.join(", ")}]`).join("; ")}`);
  const rows = await d.repo.getRunnablePortfolios(start);
  return pool(rows, CONCURRENCY, async (r) => {
    const now = d.now();
    if (now.getTime() - start.getTime() >= START_BUDGET_MS) return { portfolioId: r.portfolio.id, outcome: "skipped", detail: "time_budget" };
    return runOne(d, r, now);
  });
}
