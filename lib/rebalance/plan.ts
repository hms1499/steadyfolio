import { parseUnits } from "viem";
import { RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";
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
// Targeted assets plus any held one without a target (CELO above CELO_KEEP), which counts as target 0: sold, never bought.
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

  const values = valuesUsd(holdings, prices);
  const sells: Order[] = [];
  const buys: Order[] = [];
  for (const a of tradable(targets, holdings)) {
    const diff = (values[a] ?? 0) - ((targets[a] ?? 0) / 10000) * total;
    if (diff > 0) sells.push(sellOrder(a, diff, holdings, prices));
    else if (diff < 0) buys.push({ asset: a, side: "buy", amountIn: usdToRaw("USDT", -diff, 1), usd: -diff });
  }

  let orders = [...sells, ...buys].filter((o) => o.usd >= i.minTradeUsd);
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

// One owner batch: sells, then a fixed USDT.transfer. Sells are sized to cover the request after the
// slippage haircut, and the transfer is capped at what USDT we are guaranteed to hold afterwards (R16).
export function planWithdrawToUsdt(i: { holdings: Holdings; prices: Prices; targets: Targets; usd: number }): { sells: Order[]; transferUsdtRaw: bigint } {
  const { holdings, prices, targets } = i;
  const values = valuesUsd(holdings, prices);
  const usdtHeld = holdings.USDT ?? 0n;
  const total = totalUsd(holdings, prices);
  const all = i.usd >= total;
  const requestedRaw = usdToRaw("USDT", Math.min(i.usd, total), 1);

  let needRaw = all ? BigInt(Number.MAX_SAFE_INTEGER) * 10n ** 12n : requestedRaw - usdtHeld;
  const keep = 1 - RULES.slippageBps / 10000;
  const sells: Order[] = [];
  let proceeds = 0n;
  // Most overweight vs target first.
  const over = (a: Risk) => (values[a] ?? 0) - ((targets[a] ?? 0) / 10000) * total;
  for (const a of risky(holdings as Targets).sort((x, y) => over(y) - over(x))) {
    if (needRaw <= 0n) break;
    const v = values[a] ?? 0;
    if (v <= 0) continue;
    const o = sellOrder(a, Math.min(Number(needRaw) / 1e6 / keep, v), holdings, prices);
    if (o.amountIn === 0n) continue;
    const got = (usdToRaw("USDT", o.usd, 1) * BigInt(10000 - RULES.slippageBps)) / 10000n;
    sells.push(o);
    proceeds += got;
    needRaw -= got;
  }

  const guaranteed = usdtHeld + proceeds;
  return { sells, transferUsdtRaw: all || guaranteed < requestedRaw ? guaranteed : requestedRaw };
}
