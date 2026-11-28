import type { SessionPermissions } from "@altananetwork/sdk";
import type { executeOrders, GuardCall, simulateCalls } from "@/lib/altana/server";
import { encodePath } from "@/lib/chain/path";
import { OracleUnavailableError, type readGuardLimits, type readHoldings, type readTwapPrices, type sizeByImpact } from "@/lib/chain/reads";
import { ROUTES, RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import type { Repo, RunnablePortfolio } from "@/lib/db/repo";
import { fundBuys, planRebalance, type Order } from "@/lib/rebalance/plan";
import { investable, type Prices } from "@/lib/rebalance/weights";

type Hex = `0x${string}`;
type Risk = Exclude<AssetId, "USDT">;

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
const PRICE_SCALE = 10n ** 12n;
const START_BUDGET_MS = 45_000; // R24: no new portfolio after this, so started ones finish within maxDuration 300
// A pending row older than lock TTL + maxDuration can only come from a killed tick.
const STALE_PENDING_SEC = LOCK_TTL_SEC + 300;

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200);

// Minimal texts until Task 9 replaces them. No return promises.
const tradedText = (orders: Order[], txHash: string) =>
  `Your portfolio was rebalanced: ${orders.map((o) => `${o.side === "sell" ? "sold" : "bought"} ${o.asset} (~$${o.usd.toFixed(2)})`).join(", ")}. Transaction ${txHash}.`;
const SESSION_INVALID_TEXT =
  "The agent's permission on your wallet is no longer valid, so automatic rebalancing has stopped. Grant a new permission to resume.";

/** Expected output at the TWAP price, in raw units of the output token (reference for sizeByImpact). */
function twapOut(asset: Risk, side: "buy" | "sell", price: number): (a: bigint) => bigint {
  const p = BigInt(Math.round(price * 1e12));
  const u = 10n ** BigInt(TOKENS.USDT.decimals);
  const x = 10n ** BigInt(TOKENS[asset].decimals);
  return side === "sell" ? (a) => (a * p * u) / (x * PRICE_SCALE) : (a) => (a * x * PRICE_SCALE) / (p * u);
}

/** Task 8 stores caps as JSON ({token, limit (decimal string), period}[]); the SDK wants bigint limits. */
function permissionsFrom(caps: unknown): SessionPermissions | undefined {
  if (!Array.isArray(caps)) return undefined;
  return { spend: caps.map((c) => ({ limit: BigInt(c.limit), period: c.period, ...(c.token ? { token: c.token } : {}) })) };
}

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
    const size = async (o: Order): Promise<{ order: Order; call: GuardCall } | null> => {
      const route = ROUTES[o.asset][o.side];
      const path = encodePath(route.tokens, route.fees);
      const s = await d.reads.sizeByImpact(path, o.amountIn, twapOut(o.asset, o.side, prices[o.asset]!));
      const usd = (o.usd * Number(s.amountIn)) / Number(o.amountIn);
      if (!s.withinLimit || s.quote === 0n || usd < d.env.minTradeUsd) return null; // R19: remainder next tick
      return { order: { ...o, amountIn: s.amountIn, usd }, call: { path, amountIn: s.amountIn, minOut: (s.quote * 9900n) / 10000n, deadline } };
    };
    const sized = async (os: Order[]) => {
      const out = [];
      for (const o of os) { const s = await size(o); if (s) out.push(s); } // sequential within a wallet
      return out;
    };

    const sells = (await sized(plan.orders.filter((o) => o.side === "sell"))).slice(0, limits.swapsLeft);
    const usdtAvailable = (holdings.USDT ?? 0n) + sells.reduce((s, x) => s + x.call.minOut, 0n);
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
      permissions: permissionsFrom(r.session.caps), celoUsd: prices.CELO,
    });
    const ids = pendingIds;
    pendingIds = []; // a result exists: never re-settle these as "failed" below
    sent = true;

    if (res.status === "ok") {
      await d.repo.settleTrades(ids, { status: "ok", txHash: res.txHash, amountsOut: res.amountsOut, feeUsd: res.feeUsd });
      await d.repo.markRebalanced(id, now);
      await d.repo.addNotification(r.userId, tradedText(orders, res.txHash));
      return { portfolioId: id, outcome: "traded", detail: res.txHash };
    }
    await d.repo.settleTrades(ids, { status: "failed", error: res.code });
    if (res.kind === "session_invalid") {
      await d.repo.setSessionStatus(r.session.id, "invalid"); // also deletes the secret
      await d.repo.addNotification(r.userId, SESSION_INVALID_TEXT);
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
