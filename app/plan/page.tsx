"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { savePreset, usePreset, useWallet } from "@/lib/altana/browser";
import { ASSETS, PRESETS, RULES, type PresetId } from "@/lib/config";
import { ASSET_COLOR, ASSET_LABEL, useHoldings } from "../_components/data";
import { TokenIcon } from "../_components/token-icon";
import { Onboarding } from "../_components/shell";
import { FirstRebalance } from "./preview";
import { FORWARD } from "../_components/page-transition";

const INFO: Record<PresetId, { name: string; desc: string }> = {
  defensive: { name: "Defensive", desc: "Mostly USDT, the smallest swings." },
  balanced: { name: "Balanced", desc: "A more even split." },
  growth: { name: "Growth", desc: "More BTC and ETH, larger swings." },
};
const IDS = Object.keys(PRESETS) as PresetId[];
const pct = (id: PresetId, a: (typeof ASSETS)[number]) => (PRESETS[id][a] ?? 0) / 100;

// 10.3 Preset picker: a radio group (arrow keys move and select, one tab stop).
export default function Plan() {
  const router = useRouter();
  const wallet = useWallet();
  const saved = usePreset();
  const { data } = useHoldings(wallet?.address, 60_000);
  const [picked, setPicked] = useState<PresetId | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => { if (wallet === null) router.replace("/start"); }, [wallet, router]);
  const choice = picked ?? (saved && Object.hasOwn(PRESETS, saved) ? saved : null);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (IDS.indexOf(choice ?? IDS[0]) + (choice ? step : 0) + IDS.length) % IDS.length;
    setPicked(IDS[next]);
    refs.current[next]?.focus();
  };

  return (
    <Onboarding step={3} wide>
      <span className="eyebrow">03 / Choose your risk</span>
      <h1 className="h">Pick a portfolio</h1>
      <p>The agent keeps your wallet close to the split you pick. You can change it later.</p>
      <div role="radiogroup" aria-label="Portfolio" className="presets" onKeyDown={move}>
        {IDS.map((id, i) => {
          const on = choice === id;
          return (
            <button key={id} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on}
              tabIndex={on || (!choice && i === 0) ? 0 : -1} className="opt" onClick={() => setPicked(id)}>
              <span className="opt-head">
                <span className="opt-name">{INFO[id].name}</span>
                {on && <span className="eyebrow">✓ Selected</span>}
              </span>
              <span className="muted" style={{ fontSize: 12 }}>{INFO[id].desc}</span>
              <span className="mix" aria-hidden="true">
                {ASSETS.map((a) => <span key={a} style={{ width: `${pct(id, a)}%`, background: ASSET_COLOR[a] }} />)}
              </span>
              <span className="legend">
                {ASSETS.map((a) => <span key={a}><TokenIcon asset={a} />{ASSET_LABEL[a]} <b>{pct(id, a)}%</b></span>)}
              </span>
              <span className="opt-foot"><span className="muted">Crypto share</span><b>{pct(id, "WBTC") + pct(id, "WETH")}%</b></span>
            </button>
          );
        })}
      </div>
      {choice && data && <FirstRebalance preset={choice} name={INFO[choice].name} data={data} />}
      <div className="card pad stack tight notes" style={{ fontSize: 12 }}>
        <span><b>Gold</b> is XAUt0: it tracks the world gold price, not physical gold.</span>
        <span><b>BTC and ETH</b> are WBTC and WETH on Celo. Withdrawals pay out in USDT.</span>
        <span>No returns are promised. Prices can go down.</span>
      </div>
      <details className="more">
        <summary>How rebalancing works →</summary>
        <p className="muted">The agent trades when a holding drifts more than {RULES.driftBps / 100} points from its target (2.5 for a 10% holding), at most once an hour, within your daily limit. XAUt0: 1 token ≈ 1 troy ounce. WBTC and WETH are bridged by the Celo native bridge and swing much more than gold.</p>
      </details>
      {!choice && <p className="muted" style={{ fontSize: 12, textAlign: "center" }}>Pick a portfolio to continue.</p>}
      <button className="btn" type="button" disabled={!choice} onClick={() => { savePreset(choice!); router.push("/approve", { transitionTypes: FORWARD }); }}>
        <span>{choice ? `Continue with ${INFO[choice].name}` : "Continue"}</span><span aria-hidden="true">→</span>
      </button>
    </Onboarding>
  );
}
