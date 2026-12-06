import { ROUTES, RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";
import { planRebalance, portfolioFloorUsd } from "./plan";
import { investable, outOfBand, totalUsd, weightsBps, type Holdings, type Prices } from "./weights";

export type PreviewOrder = { asset: Exclude<AssetId, "USDT">; side: "buy" | "sell"; usd: number };
export type PreviewDay = { orders: PreviewOrder[]; weights: Partial<Record<AssetId, number>> };
export type Preview = { totalUsd: number; capUsd: number; days: PreviewDay[]; settled: boolean; poolFeesUsd: number };

const DAY_MS = 86_400_000;
const MAX_DAYS = 7;

/** The wallet as the agent will see it after setup: both registrations paid in CELO, the reserve kept out of the mix. */
export function afterSetup(h: Holdings, setupFeeWei: bigint, keepWei: bigint): Holdings {
  const celo = h.CELO ?? 0n;
  return investable({ ...h, CELO: celo > setupFeeWei ? celo - setupFeeWei : 0n }, keepWei);
}

/**
 * Runs the real planner day by day (hourly runs, the daily limit fixed at setup) to show what the agent will trade
 * before the user grants access. Prices are held still and fees are not deducted, so amounts are estimates.
 */
// running: the portfolio has traded before (a mix change), so the band check and the running floor apply from the first run.
export function previewRebalance(i: { holdings: Holdings; prices: Prices; targets: Targets; minTradeUsd: number; capUsd?: number; running?: boolean }): Preview {
  const h: Holdings = { ...i.holdings };
  const total = totalUsd(h, i.prices);
  // capUsd: the limit the setup writes, from the wallet before the grant fee (app/api/session-key/route.ts).
  const capUsd = i.capUsd ?? (total * RULES.capShareBps) / 10000;
  const out: Preview = { totalUsd: total, capUsd, days: [], settled: false, poolFeesUsd: 0 };
  if (total < portfolioFloorUsd(!!i.running)) return out;

  let last: Date | null = i.running ? new Date(-DAY_MS) : null; // a past rebalance, outside the cooldown
  let done = false;
  for (let d = 0; d < MAX_DAYS && !done; d++) {
    let left = capUsd;
    const orders: PreviewOrder[] = [];
    for (let run = 0; run < RULES.maxSwapsPerDay; run++) {
      const now = new Date(d * DAY_MS + run * RULES.cooldownSec * 1000);
      const p = planRebalance({ holdings: h, prices: i.prices, targets: i.targets, lastRebalanceAt: last, now, remainingNotionalUsd: left, minTradeUsd: i.minTradeUsd });
      if (p.action === "skip") { done = p.reason !== "no_notional_left"; break; }
      for (const o of p.orders) {
        const unit = 10 ** TOKENS[o.asset].decimals;
        if (o.side === "buy") {
          h.USDT = (h.USDT ?? 0n) - o.amountIn;
          h[o.asset] = (h[o.asset] ?? 0n) + BigInt(Math.floor((o.usd / i.prices[o.asset]!) * unit));
        } else {
          h[o.asset] = (h[o.asset] ?? 0n) - o.amountIn;
          h.USDT = (h.USDT ?? 0n) + BigInt(Math.floor(o.usd * 1e6));
        }
        left -= o.usd;
        out.poolFeesUsd += (o.usd * ROUTES[o.asset][o.side].fees[0]) / 1e6;
        const same = orders.find((x) => x.asset === o.asset && x.side === o.side);
        if (same) same.usd += o.usd;
        else orders.push({ asset: o.asset, side: o.side, usd: o.usd });
      }
      last = now;
    }
    if (orders.length) out.days.push({ orders, weights: weightsBps(h, i.prices) });
  }
  out.settled = !outOfBand(weightsBps(h, i.prices), i.targets);
  return out;
}
