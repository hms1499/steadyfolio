import { parseUnits } from "viem";
import { RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";
import { maxDriftBps, totalUsd, valuesUsd, weightsBps, type Holdings, type Prices } from "./weights";

export type Order = { asset: Exclude<AssetId, "USDT">; side: "buy" | "sell"; amountIn: bigint; usd: number };
export type SkipReason = "below_minimum" | "cooldown" | "in_band" | "orders_too_small" | "no_notional_left";
export type Plan =
  | { action: "skip"; reason: SkipReason }
  | { action: "trade"; reason: "initial" | "drift"; orders: Order[] };

type Risk = Exclude<AssetId, "USDT">;

// USD -> raw units, floored at 6 dp so we never round up past what we hold.
function usdToRaw(asset: AssetId, usd: number, price: number): bigint {
  const units = Math.floor((usd / price) * 1e6) / 1e6;
  return parseUnits(units.toFixed(6), TOKENS[asset].decimals);
}

// Sell order for `usd` of `asset`, capped at holdings (selling it all returns exact holdings).
function sellOrder(asset: Risk, usd: number, h: Holdings, p: Prices): Order {
  const held = h[asset] ?? 0n;
  const raw = usdToRaw(asset, usd, p[asset]!);
  return raw >= held ? { asset, side: "sell", amountIn: held, usd: valuesUsd(h, p)[asset]! } : { asset, side: "sell", amountIn: raw, usd };
}

const risky = (t: Targets): Risk[] => (Object.keys(t) as AssetId[]).filter((a): a is Risk => a !== "USDT");

export function planRebalance(i: {
  holdings: Holdings; prices: Prices; targets: Targets; lastRebalanceAt: Date | null; now: Date;
  remainingNotionalUsd: number; minTradeUsd: number;
}): Plan {
  const { holdings, prices, targets } = i;
  const total = totalUsd(holdings, prices);
  if (total < RULES.minPortfolioUsd) return { action: "skip", reason: "below_minimum" };

  const initial = i.lastRebalanceAt === null;
  if (!initial) {
    if (maxDriftBps(weightsBps(holdings, prices), targets) <= RULES.driftBps) return { action: "skip", reason: "in_band" };
    if ((i.now.getTime() - i.lastRebalanceAt!.getTime()) / 1000 < RULES.cooldownSec) return { action: "skip", reason: "cooldown" };
  }

  const values = valuesUsd(holdings, prices);
  const sells: Order[] = [];
  const buys: Order[] = [];
  for (const a of risky(targets)) {
    const diff = (values[a] ?? 0) - (targets[a]! / 10000) * total;
    if (diff > 0) sells.push(sellOrder(a, diff, holdings, prices));
    else if (diff < 0) buys.push({ asset: a, side: "buy", amountIn: usdToRaw("USDT", -diff, 1), usd: -diff });
  }

  let orders = [...sells, ...buys].filter((o) => o.usd >= i.minTradeUsd);
  if (orders.length === 0) return { action: "skip", reason: "orders_too_small" };

  const notional = orders.reduce((s, o) => s + o.usd, 0);
  if (i.remainingNotionalUsd <= 0) return { action: "skip", reason: "no_notional_left" };
  if (notional > i.remainingNotionalUsd) {
    const f = i.remainingNotionalUsd / notional;
    const scale = BigInt(Math.floor(f * 1e9));
    orders = orders.map((o) => ({ ...o, amountIn: (o.amountIn * scale) / 1_000_000_000n, usd: o.usd * f }));
  }
  return { action: "trade", reason: initial ? "initial" : "drift", orders };
}

export function fundBuys(buys: Order[], usdtAvailableRaw: bigint): Order[] {
  const need = buys.reduce((s, o) => s + o.amountIn, 0n);
  if (need <= usdtAvailableRaw) return buys;
  return buys.map((o) => ({
    ...o,
    amountIn: (o.amountIn * usdtAvailableRaw) / need,
    usd: o.usd * (Number(usdtAvailableRaw) / Number(need)),
  }));
}

export function planWithdrawToUsdt(i: { holdings: Holdings; prices: Prices; targets: Targets; usd: number }): { sells: Order[]; transferUsdtRaw: bigint } {
  const { holdings, prices, targets } = i;
  const values = valuesUsd(holdings, prices);
  const usdtHeld = holdings.USDT ?? 0n;
  const usdtUsd = values.USDT ?? 0;
  const total = totalUsd(holdings, prices);

  let need = Math.max(0, Math.min(i.usd, total) - usdtUsd);
  const sells: Order[] = [];
  // Most overweight vs target first.
  const over = (a: Risk) => (values[a] ?? 0) - ((targets[a] ?? 0) / 10000) * total;
  for (const a of risky(holdings as Targets).sort((x, y) => over(y) - over(x))) {
    if (need <= 0) break;
    const v = values[a] ?? 0;
    if (v <= 0) continue;
    const o = sellOrder(a, Math.min(need, v), holdings, prices);
    sells.push(o);
    need -= o.usd;
  }

  if (i.usd >= total) {
    const sold = sells.reduce((s, o) => s + o.usd, 0);
    return { sells, transferUsdtRaw: usdtHeld + usdToRaw("USDT", sold, 1) };
  }
  return { sells, transferUsdtRaw: usdToRaw("USDT", i.usd, 1) };
}
