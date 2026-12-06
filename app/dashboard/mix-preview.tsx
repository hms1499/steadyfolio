"use client";

import { useMemo } from "react";
import { ASSETS, PRESETS, type AssetId, type PresetId } from "@/lib/config";
import { previewRebalance } from "@/lib/rebalance/preview";
import { investable, weightsBps, type Holdings, type Prices } from "@/lib/rebalance/weights";
import { ASSET_COLOR, ASSET_LABEL, usd } from "../_components/data";
import { TokenIcon } from "../_components/token-icon";
import { Bar } from "../plan/preview";

/** Before Save: what the agent would trade to reach another mix, day by day, from the real planner (estimate). */
export function MixPreview({ preset, holdings, prices, minTradeUsd, capUsd, keepWei }: {
  preset: PresetId; holdings: Partial<Record<AssetId, string>>; prices: Prices; minTradeUsd: number; capUsd: number; keepWei: bigint | null;
}) {
  const h = useMemo(() => {
    const raw = Object.fromEntries(Object.entries(holdings).map(([a, v]) => [a, BigInt(v!)])) as Holdings;
    return investable(raw, keepWei ?? raw.CELO ?? 0n); // fee unknown: all CELO kept, as the agent does
  }, [holdings, keepWei]);
  const p = useMemo(() => previewRebalance({ holdings: h, prices, targets: PRESETS[preset], minTradeUsd, capUsd, running: true }),
    [h, prices, preset, minTradeUsd, capUsd]);
  const name = preset[0].toUpperCase() + preset.slice(1);
  const last = p.days.at(-1)?.weights ?? weightsBps(h, prices);
  const end = p.settled
    ? p.days.length ? `After ${p.days.length === 1 ? "one day" : `${p.days.length} days`} your wallet matches the ${name} mix.` : `Your wallet is already within the ${name} mix's ranges: no trade.`
    : `Then it stays at ${ASSETS.map((a) => `${ASSET_LABEL[a]} ${Math.round((last[a] ?? 0) / 10) / 10}%`).join(", ")}: the last gaps are under ${usd(minTradeUsd)} each.`;

  return (
    <div className="stack tight" aria-live="polite" aria-label={`What changing to ${name} would trade`}>
      <div>
        <Bar label="Now" w={weightsBps(h, prices)} />
        {p.days.map((d, i) => <Bar key={i} label={p.days.length === 1 ? "After" : `After day ${i + 1}`} w={d.weights} />)}
        <Bar label={name} w={PRESETS[preset]} />
        <span className="pv-legend">{ASSETS.map((a) => <span key={a}><i style={{ background: ASSET_COLOR[a] }} />{ASSET_LABEL[a]}</span>)}</span>
      </div>
      {p.days.length > 0 && (
        <ol className="pv-days">
          {p.days.map((d, i) => (
            <li key={i}>
              <span className="eyebrow pv-when"><span>Day {i + 1}</span><span>{i === 0 ? "from the next check" : "after the daily limit resets"}</span></span>
              {d.orders.map((o) => (
                <span key={o.asset + o.side} className="pv-line"><span className="inline" style={{ gap: 6 }}><TokenIcon asset={o.asset} />{o.side === "buy" ? "Buy" : "Sell"} {ASSET_LABEL[o.asset]}</span><b>about {usd(o.usd)}</b></span>
              ))}
              <span className="pv-line muted">Uses {usd(d.orders.reduce((s, o) => s + o.usd, 0))} of the {usd(p.capUsd)} daily limit</span>
            </li>
          ))}
        </ol>
      )}
      <p className="fine">{end}</p>
      {p.days.length > 0 && <p className="muted fine">Pool fees about {usd(p.poolFeesUsd)}, plus a network fee under $0.01 per rebalance in USDT. Estimates at current prices; the agent waits 1 hour between rebalances.</p>}
    </div>
  );
}
