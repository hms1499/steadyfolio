import { ASSETS, type AssetId, type Targets } from "@/lib/config";
import { bandBps } from "@/lib/rebalance/weights";

export type Weights = Record<AssetId, number>; // bps over ASSETS

/** Weights after the gold price moves by `goldMovePct` while every other price stays put. */
export function driftedWeights(t: Targets, goldMovePct: number): Weights {
  const value = (a: AssetId) => (t[a] ?? 0) * (a === "XAUT0" ? 1 + goldMovePct / 100 : 1);
  const total = ASSETS.reduce((s, a) => s + value(a), 0);
  return Object.fromEntries(ASSETS.map((a) => [a, (value(a) * 10000) / total])) as Weights;
}

/**
 * What the agent would do from weights `w`, in the planner's order (lib/rebalance/plan.ts): every risk asset over
 * target is sold for USDT, then USDT buys every risk asset under target. `afterSells` is the mix between the two.
 */
export function rebalanceSteps(t: Targets, w: Weights) {
  const target = (a: AssetId) => t[a] ?? 0;
  const risky = ASSETS.filter((a) => a !== "USDT");
  const sells = risky.filter((a) => w[a] > target(a));
  const afterSells = { ...w };
  for (const a of sells) {
    afterSells.USDT += w[a] - target(a);
    afterSells[a] = target(a);
  }
  return {
    outOfBand: ASSETS.filter((a) => Math.abs(w[a] - target(a)) > bandBps(target(a))),
    sells,
    buys: risky.filter((a) => w[a] < target(a)),
    afterSells,
  };
}
