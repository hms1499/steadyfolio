import { parseUnits } from "viem";
import { GUARD_MIN_NOTIONAL_USDT, RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";
import { outOfBand, totalUsd, valuesUsd, weightsBps, type Holdings, type Prices } from "./weights";

export type Order = { asset: Exclude<AssetId, "USDT">; side: "buy" | "sell"; amountIn: bigint; usd: number };
export type SkipReason = "below_minimum" | "cooldown" | "in_band" | "orders_too_small" | "no_notional_left";
export type Plan =
  | { action: "skip"; reason: SkipReason }
  | { action: "trade"; reason: "initial" | "drift"; orders: Order[] };

type Risk = Exclude<AssetId, "USDT">;

// USD -> raw units. Round at 9 dp (absorbs float noise), then truncate to 6 dp so we never round up.
function usdToRaw(asset: AssetId, usd: number, price: number): bigint {
  if (!Number.isFinite(usd) || usd < 0) throw new Error(`invalid usd amount: ${usd}`);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`invalid price for ${asset}: ${price}`);
  const [whole, frac] = (usd / price).toFixed(9).split(".");
  return parseUnits(`${whole}.${frac.slice(0, 6)}`, TOKENS[asset].decimals);
}

// Sell order for `usd` of `asset`, capped at holdings; order.usd is the value of the raw amount actually sold.
function sellOrder(asset: Risk, usd: number, h: Holdings, p: Prices): Order {
  const held = h[asset] ?? 0n;
  const want = usdToRaw(asset, usd, p[asset]!);
  const amountIn = want >= held ? held : want;
  return { asset, side: "sell", amountIn, usd: valuesUsd({ [asset]: amountIn }, p)[asset]! };
}

const risky = (t: Targets): Risk[] => (Object.keys(t) as AssetId[]).filter((a): a is Risk => a !== "USDT");
// Targeted assets plus any held one without a target (CELO above the reserve), which counts as target 0: sold, never bought.
const tradable = (t: Targets, h: Holdings): Risk[] => [...new Set([...risky(t), ...risky(h as Targets).filter((a) => (h[a] ?? 0n) > 0n)])];

/** $30 to start; a running portfolio stops only under the lower floor, so fees or a small price move can't strand it. */
export const portfolioFloorUsd = (running: boolean) => (running ? RULES.runningMinUsd : RULES.minPortfolioUsd);

// Spend the daily notional on sells, then buys. Within each side, orders that fit are filled in full, largest first;
// what is left goes to the largest order that did not fit. Scaling every order down instead leaves several small
// remainders that later fall under minTradeUsd and strand the portfolio off target.
function fillCap(orders: Order[], cap: number, minTradeUsd: number): Order[] {
  let left = cap;
  const picked = new Map<Order, Order>();
  for (const side of ["sell", "buy"] as const) {
    const rest: Order[] = [];
    for (const o of orders.filter((x) => x.side === side).sort((x, y) => y.usd - x.usd)) {
      if (o.usd <= left) { picked.set(o, o); left -= o.usd; } else rest.push(o);
    }
    if (rest.length && left >= minTradeUsd && left > 0) {
      const o = rest[0];
      const amountIn = (o.amountIn * BigInt(Math.floor((left / o.usd) * 1e9))) / 1_000_000_000n;
      if (amountIn > 0n) { picked.set(o, { ...o, amountIn, usd: left }); left = 0; }
    }
  }
  return orders.flatMap((o) => (picked.has(o) ? [picked.get(o)!] : [])); // keep sells-then-buys order
}

/** What each holding needs to reach its target (sells, then buys): the planner's diff before the minimum, the daily limit and sizing. */
export function gapOrders(holdings: Holdings, prices: Prices, targets: Targets): Order[] {
  const total = totalUsd(holdings, prices);
  const values = valuesUsd(holdings, prices);
  const sells: Order[] = [];
  const buys: Order[] = [];
  for (const a of tradable(targets, holdings)) {
    const diff = (values[a] ?? 0) - ((targets[a] ?? 0) / 10000) * total;
    if (diff > 0) sells.push(sellOrder(a, diff, holdings, prices));
    else if (diff < 0) buys.push({ asset: a, side: "buy", amountIn: usdToRaw("USDT", -diff, 1), usd: -diff });
  }
  return [...sells, ...buys];
}

export function planRebalance(i: {
  holdings: Holdings; prices: Prices; targets: Targets; lastRebalanceAt: Date | null; now: Date;
  remainingNotionalUsd: number; minTradeUsd: number;
}): Plan {
  const { holdings, prices, targets } = i;
  for (const a of risky(targets)) usdToRaw(a, 0, prices[a] ?? NaN); // throws on a missing/invalid price
  const total = totalUsd(holdings, prices);
  const initial = i.lastRebalanceAt === null;
  if (total < portfolioFloorUsd(!initial)) return { action: "skip", reason: "below_minimum" };

  if (!initial) {
    if (!outOfBand(weightsBps(holdings, prices), targets)) return { action: "skip", reason: "in_band" };
    if ((i.now.getTime() - i.lastRebalanceAt!.getTime()) / 1000 < RULES.cooldownSec) return { action: "skip", reason: "cooldown" };
  }

  let orders = gapOrders(holdings, prices, targets).filter((o) => o.usd >= i.minTradeUsd);
  if (orders.length === 0) return { action: "skip", reason: "orders_too_small" };

  if (i.remainingNotionalUsd <= 0) return { action: "skip", reason: "no_notional_left" };
  orders = fillCap(orders, i.remainingNotionalUsd, i.minTradeUsd);
  if (orders.length === 0) return { action: "skip", reason: "no_notional_left" };
  return { action: "trade", reason: initial ? "initial" : "drift", orders };
}

export function fundBuys(buys: Order[], usdtAvailableRaw: bigint, minTradeUsd = 0): Order[] {
  const need = buys.reduce((s, o) => s + o.amountIn, 0n);
  if (need <= usdtAvailableRaw) return buys.filter((o) => o.amountIn > 0n);
  return buys
    .map((o) => ({
      ...o,
      amountIn: (o.amountIn * usdtAvailableRaw) / need,
      usd: o.usd * (Number(usdtAvailableRaw) / Number(need)),
    }))
    .filter((o) => o.amountIn > 0n && o.usd >= minTradeUsd);
}

export type WithdrawSell = Order & { minOut: bigint };
export type WaitingReason = "price_gap" | "below_guard_min" | "daily_limit" | "no_swaps" | "no_limits";
export type Waiting = { asset?: Risk; usd: number; reason: WaitingReason };
/** Live sell sizing per asset: the amount within the impact limit and its quote, or "price_gap" when none is. */
export type Sellable = Partial<Record<Risk, { amountIn: bigint; quote: bigint } | "price_gap">>;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** One line per reason that doesn't name an asset: the allowance and swap limits hold back a sum, not a token. */
export function mergeWaiting(waiting: Waiting[], into?: WaitingReason): Waiting[] {
  const out = waiting.filter((w) => w.reason === "price_gap" || w.reason === "below_guard_min");
  for (const reason of into ? [into] : (["daily_limit", "no_swaps"] as const)) {
    const of = waiting.filter((w) => (into ? !out.includes(w) : w.reason === reason));
    if (of.length) out.push({ usd: of.reduce((s, w) => s + w.usd, 0), reason });
  }
  return out;
}

/**
 * Withdraw to USDT within every guard rule: sells under GUARD_MIN_NOTIONAL_USDT are raised or dropped, quotes stay
 * within the remaining allowance minus the slippage headroom, at most swapsLeft sells, assets with a price gap wait.
 * maxUsd and waiting always describe the "max" plan. The transfer is capped at the USDT guaranteed afterwards (R16).
 */
export function planWithdrawToUsdt(i: {
  holdings: Holdings; prices: Prices; targets: Targets; usd: number | "max";
  sellable: Sellable; remainingNotionalUsd: number; swapsLeft: number;
}): { sells: WithdrawSell[]; transferUsdtRaw: bigint; maxUsd: number; waiting: Waiting[] } {
  const { holdings, prices, targets, sellable } = i;
  const values = valuesUsd(holdings, prices);
  const total = totalUsd(holdings, prices);
  const usdtHeld = holdings.USDT ?? 0n;
  const keep = BigInt(10000 - RULES.slippageBps);
  const minQuote = ceilDiv(GUARD_MIN_NOTIONAL_USDT * 10000n, keep); // smallest quote whose minOut clears the guard
  // Most overweight vs target first.
  const over = (a: Risk) => (values[a] ?? 0) - ((targets[a] ?? 0) / 10000) * total;
  const order = risky(holdings as Targets).filter((a) => (holdings[a] ?? 0n) > 0n).sort((x, y) => over(y) - over(x));

  const walk = (need: bigint | null) => {
    let capLeft = (BigInt(Math.round(Math.max(0, i.remainingNotionalUsd) * 1e6)) * keep) / 10000n;
    let slots = i.swapsLeft, proceeds = 0n;
    const sells: WithdrawSell[] = [], waiting: Waiting[] = [];
    const part = (a: Risk, raw: bigint) => ((values[a] ?? 0) * Number(raw)) / Number(holdings[a]!);
    for (const a of order) {
      if (need !== null && need <= 0n) break;
      const held = holdings[a]!, s = sellable[a];
      if (!s || s === "price_gap") { waiting.push({ asset: a, usd: values[a] ?? 0, reason: "price_gap" }); continue; }
      if (held > s.amountIn) waiting.push({ asset: a, usd: part(a, held - s.amountIn), reason: "price_gap" });
      if (slots <= 0) { waiting.push({ asset: a, usd: part(a, s.amountIn), reason: "no_swaps" }); continue; }
      let want = s.quote < capLeft ? s.quote : capLeft;
      if (need !== null) { const needed = ceilDiv(need * 10000n, keep); if (needed < want) want = needed; }
      if (want < minQuote) {
        if (minQuote <= s.quote && minQuote <= capLeft) want = minQuote;
        else { waiting.push({ asset: a, usd: part(a, s.amountIn), reason: s.quote < minQuote ? "below_guard_min" : "daily_limit" }); continue; }
      }
      const quoteFor = (amt: bigint) => (s.quote * amt) / s.amountIn;
      let amountIn = want >= s.quote ? s.amountIn : ceilDiv(s.amountIn * want, s.quote);
      if (amountIn > s.amountIn) amountIn = s.amountIn;
      if (quoteFor(amountIn) > capLeft) amountIn -= 1n; // ceil overshot the allowance by one unit
      const quote = quoteFor(amountIn), minOut = (quote * keep) / 10000n;
      if (minOut < GUARD_MIN_NOTIONAL_USDT) { waiting.push({ asset: a, usd: part(a, s.amountIn), reason: "daily_limit" }); continue; }
      sells.push({ asset: a, side: "sell", amountIn, usd: valuesUsd({ [a]: amountIn }, prices)[a]!, minOut });
      if (amountIn < s.amountIn) waiting.push({ asset: a, usd: part(a, s.amountIn - amountIn), reason: "daily_limit" });
      slots--; capLeft -= quote; proceeds += minOut;
      if (need !== null) need -= minOut;
    }
    return { sells, waiting, guaranteed: usdtHeld + proceeds };
  };

  const max = walk(null);
  const maxUsd = Number(max.guaranteed) / 1e6;
  const waiting = mergeWaiting(max.waiting);
  if (i.usd === "max") return { sells: max.sells, transferUsdtRaw: max.guaranteed, maxUsd, waiting };
  const requestedRaw = usdToRaw("USDT", i.usd, 1);
  const r = walk(requestedRaw - usdtHeld);
  return { sells: r.sells, transferUsdtRaw: r.guaranteed < requestedRaw ? r.guaranteed : requestedRaw, maxUsd, waiting };
}
