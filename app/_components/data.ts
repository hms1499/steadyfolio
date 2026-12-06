"use client";

import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { RULES, TOKENS, type AssetId } from "@/lib/config";
import { fromCeloFees, type CeloFees } from "@/lib/rebalance/fees";

export type HoldingsResponse = { holdings: Partial<Record<AssetId, string>>; prices: Partial<Record<AssetId, number>>; totalUsd: number; minTradeUsd?: number; celoFees?: CeloFees | null };

/** Polls the public holdings API; `error` is the last failure, cleared by the next success. */
export function useHoldings(wallet: string | undefined, everyMs = 10_000) {
  const [data, setData] = useState<HoldingsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/holdings?wallet=${wallet}`, { cache: "no-store" });
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        setData(j);
        setError(null);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    };
    load();
    const t = setInterval(load, everyMs);
    return () => { alive = false; clearInterval(t); };
  }, [wallet, everyMs]);
  return { data, error };
}

export const raw = (h: HoldingsResponse | null, a: AssetId) => BigInt(h?.holdings[a] ?? "0");
/** The deposit gate: a portfolio worth the minimum (any mix, so a v1 wallet holding gold can move) and CELO for both registration fees. */
// CELO: the live setup amount (two Altana registrations); closed while the fee is unknown, since a setup that fails
// after the first paid registration costs the user that fee.
export const depositOk = (h: HoldingsResponse | null) => {
  const needs = fromCeloFees(h?.celoFees);
  return { value: (h?.totalUsd ?? 0) >= RULES.minPortfolioUsd, celo: !!needs && raw(h, "CELO") >= needs.setupWei };
};
export const amount = (h: HoldingsResponse | null, a: AssetId) => Number(formatUnits(raw(h, a), TOKENS[a].decimals));
export const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const ASSET_LABEL: Record<AssetId, string> = { USDT: "USDT", XAUT0: "Gold", WBTC: "Bitcoin", WETH: "Ether", CELO: "CELO" };
export const ASSET_COLOR: Record<AssetId, string> = { USDT: "var(--fg)", XAUT0: "var(--gold)", WBTC: "var(--btc)", WETH: "var(--eth)", CELO: "var(--spot)" };
