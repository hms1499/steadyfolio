import { formatUnits } from "viem";
import { CELO_KEEP_FLOOR, RULES, TOKENS, type AssetId, type Targets } from "@/lib/config";

export type Holdings = Partial<Record<AssetId, bigint>>; // raw units
export type Prices = Partial<Record<AssetId, number>>; // USD per whole token, USDT = 1

/** Holdings the agent may trade: the invested assets, plus only the CELO above CELO_KEEP (sold, never bought). */
export function investable(h: Holdings): Holdings {
  const { CELO, ...rest } = h;
  if (CELO === undefined) return rest;
  return { ...rest, CELO: CELO > CELO_KEEP_FLOOR ? CELO - CELO_KEEP_FLOOR : 0n };
}

export function valuesUsd(h: Holdings, p: Prices): Partial<Record<AssetId, number>> {
  const out: Partial<Record<AssetId, number>> = {};
  for (const a of Object.keys(h) as AssetId[]) {
    out[a] = Number(formatUnits(h[a]!, TOKENS[a].decimals)) * (p[a] ?? 0);
  }
  return out;
}

export function totalUsd(h: Holdings, p: Prices): number {
  return Object.values(valuesUsd(h, p)).reduce((s, v) => s + v!, 0);
}

export function weightsBps(h: Holdings, p: Prices): Partial<Record<AssetId, number>> {
  const v = valuesUsd(h, p);
  const total = Object.values(v).reduce((s, x) => s + x!, 0);
  if (total <= 0) return {};
  const out: Partial<Record<AssetId, number>> = {};
  for (const a of Object.keys(v) as AssetId[]) out[a] = (v[a]! / total) * 10000;
  return out;
}

export function maxDriftBps(w: Partial<Record<AssetId, number>>, t: Targets): number {
  const keys = new Set([...Object.keys(w), ...Object.keys(t)] as AssetId[]);
  let max = 0;
  for (const a of keys) max = Math.max(max, Math.abs((w[a] ?? 0) - (t[a] ?? 0)));
  return max;
}

/** Allowed drift for one asset, in bps of the portfolio (5/25 rule); untargeted assets keep the absolute band. */
export const bandBps = (targetBps: number) =>
  targetBps > 0 ? Math.min(RULES.driftBps, (targetBps * RULES.driftRelBps) / 10000) : RULES.driftBps;

export function outOfBand(w: Partial<Record<AssetId, number>>, t: Targets): boolean {
  const keys = new Set([...Object.keys(w), ...Object.keys(t)] as AssetId[]);
  return [...keys].some((a) => Math.abs((w[a] ?? 0) - (t[a] ?? 0)) > bandBps(t[a] ?? 0));
}
