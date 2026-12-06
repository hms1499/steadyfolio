"use client";

import { useMemo } from "react";
import { ASSETS, PRESETS, RULES, type AssetId, type PresetId } from "@/lib/config";
import { afterSetup, previewRebalance } from "@/lib/rebalance/preview";
import { celoText, fromCeloFees } from "@/lib/rebalance/fees";
import { weightsBps, type Holdings } from "@/lib/rebalance/weights";
import { ASSET_COLOR, ASSET_LABEL, usd, type HoldingsResponse } from "../_components/data";
import { TokenIcon } from "../_components/token-icon";

const DAY = ["Today", "Tomorrow"];
const dayName = (i: number) => DAY[i] ?? `Day ${i + 1}`;

export function Bar({ label, w }: { label: string; w: Partial<Record<AssetId, number>> }) {
  return (
    <div className="pv-row">
      <span className="muted">{label}</span>
      <span className="mix" aria-hidden="true">
        {ASSETS.map((a) => (w[a] ?? 0) > 5 && <span key={a} style={{ width: `${(w[a] ?? 0) / 100}%`, background: ASSET_COLOR[a] }} />)}
      </span>
    </div>
  );
}

/** What the agent will trade first for this preset, from the wallet's current holdings and the real planner. */
export function FirstRebalance({ preset, name, data }: { preset: PresetId; name: string; data: HoldingsResponse }) {
  const needs = useMemo(() => fromCeloFees(data.celoFees), [data.celoFees]);
  // Fee unknown: count all CELO as spent on setup, so nothing is shown as invested CELO (the deposit gate is closed anyway).
  const holdings = useMemo(() => {
    const h = Object.fromEntries(Object.entries(data.holdings).map(([a, v]) => [a, BigInt(v!)])) as Holdings;
    return needs ? afterSetup(h, needs.setupFeeWei, needs.keepWei) : afterSetup(h, h.CELO ?? 0n, 0n);
  }, [data.holdings, needs]);
  const p = useMemo(
    () => previewRebalance({ holdings, prices: data.prices, targets: PRESETS[preset], minTradeUsd: data.minTradeUsd ?? RULES.minTradeUsdFloor,
      capUsd: (data.totalUsd * RULES.capShareBps) / 10000 }),
    [holdings, data.prices, data.minTradeUsd, data.totalUsd, preset],
  );
  if (p.totalUsd < RULES.minPortfolioUsd) return null;
  const min = usd(data.minTradeUsd ?? RULES.minTradeUsdFloor);
  const last = p.days.at(-1)?.weights ?? weightsBps(holdings, data.prices);
  const after = p.settled
    ? p.days.length
      ? `After ${p.days.length === 1 ? "today" : `${p.days.length} days`} your wallet matches the ${name} split. From then on the agent only trades when a holding drifts outside its band.`
      : `Your wallet already matches the ${name} split. The agent only trades when a holding drifts outside its band.`
    : `Then your wallet stays at ${ASSETS.map((a) => `${ASSET_LABEL[a]} ${Math.round((last[a] ?? 0) / 10) / 10}%`).join(", ")}. The last gaps are under ${min} each, so the agent leaves them until prices or a deposit make them bigger.`;

  return (
    <section className="card pad stack tight preview" aria-labelledby="pv-title" aria-live="polite">
      <div className="opt-head">
        <h2 id="pv-title" className="opt-name">Your first rebalance</h2>
        <span className="eyebrow">Estimate</span>
      </div>
      <p>Your wallet now: <b>{usd(p.totalUsd)}</b> to invest. {needs ? `${celoText(needs.keepWei)} CELO stays aside for renewal fees and is not invested.` : "CELO for Altana's fees stays aside and is not invested."}</p>
      <div>
        <Bar label="Now" w={weightsBps(holdings, data.prices)} />
        {p.days.map((d, i) => <Bar key={i} label={i === 0 ? "After today" : `After ${dayName(i).toLowerCase()}`} w={d.weights} />)}
        <Bar label="Target" w={PRESETS[preset]} />
        <span className="pv-legend">
          {ASSETS.map((a) => <span key={a}><i style={{ background: ASSET_COLOR[a] }} />{ASSET_LABEL[a]}</span>)}
        </span>
      </div>
      {p.days.length > 0 && (
        <ol className="pv-days">
          {p.days.map((d, i) => (
            <li key={i}>
              <span className="eyebrow pv-when"><span>{dayName(i)}</span><span>{i === 0 ? "within an hour of setup" : "after the daily limit resets"}</span></span>
              {d.orders.map((o) => (
                <span key={o.asset + o.side} className="pv-line"><span className="inline" style={{ gap: 6 }}><TokenIcon asset={o.asset} />{o.side === "buy" ? "Buy" : "Sell"} {ASSET_LABEL[o.asset]}</span><b>{usd(o.usd)}</b></span>
              ))}
              <span className="pv-line muted">Uses {usd(d.orders.reduce((s, o) => s + o.usd, 0))} of the {usd(p.capUsd)} daily limit</span>
            </li>
          ))}
        </ol>
      )}
      <p className="pv-after">{after}</p>
      <p className="muted">Pool fees about {usd(p.poolFeesUsd)} in total. Network fees come out of your CELO. Prices move, so amounts are estimates.</p>
      {p.days.length > 1 && (
        <details className="more">
          <summary>Why not all today? →</summary>
          <p className="muted">The agent trades at most half of your portfolio per day ({usd(p.capUsd)} of {usd(p.totalUsd)}), so one bad price can never move all of it. Gaps under {min} are left alone because fees would cost more than they fix.</p>
        </details>
      )}
    </section>
  );
}
