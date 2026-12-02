"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { savePreset, usePreset, useWallet } from "@/lib/altana/browser";
import { ASSETS, PRESETS, RULES, type PresetId } from "@/lib/config";
import { ASSET_COLOR, ASSET_LABEL } from "../_components/data";
import { Onboarding } from "../_components/shell";

const INFO: Record<PresetId, { name: string; code: string; desc: string }> = {
  defensive: { name: "Defensive", code: "DEF", desc: "Mostly USDT, the smallest swings." },
  balanced: { name: "Balanced", code: "BAL", desc: "A more even split." },
  growth: { name: "Growth", code: "GRO", desc: "More BTC and ETH, larger swings accepted." },
};

// 10.3 Preset picker
export default function Plan() {
  const router = useRouter();
  const wallet = useWallet();
  const saved = usePreset();
  const [picked, setPicked] = useState<PresetId | null>(null);
  useEffect(() => { if (wallet === null) router.replace("/start"); }, [wallet, router]);
  const choice = picked ?? (saved && Object.hasOwn(PRESETS, saved) ? saved : null);

  return (
    <Onboarding step={3}>
      <span className="eyebrow">03 / Choose your risk</span>
      <h1 className="h">Pick a portfolio</h1>
      <p>The agent keeps your wallet close to this split between {ASSETS.map((a) => ASSET_LABEL[a]).join(", ")}.</p>
      {(Object.keys(PRESETS) as PresetId[]).map((id) => (
        <button key={id} type="button" className="opt" aria-pressed={choice === id} onClick={() => setPicked(id)}>
          <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ font: "700 17px Arial, Helvetica, sans-serif" }}>{INFO[id].name}</span>
            <span className="eyebrow">[ {INFO[id].code} ]</span>
          </span>
          <span className="mix" aria-hidden="true">
            {ASSETS.map((a) => <span key={a} style={{ width: `${(PRESETS[id][a] ?? 0) / 100}%`, background: ASSET_COLOR[a] }} />)}
          </span>
          <span style={{ display: "block", fontSize: 12 }}>{ASSETS.map((a) => `${ASSET_LABEL[a]} ${(PRESETS[id][a] ?? 0) / 100}%`).join(" · ")}</span>
          <span className="muted" style={{ display: "block", fontSize: 12 }}>{INFO[id].desc}</span>
        </button>
      ))}
      <div className="card pad stack tight" style={{ fontSize: 12 }}>
        <p><b>Gold here is XAUt0</b>: it tracks the world gold price (1 token ≈ 1 troy ounce). It is <b>not</b> physical or local gold such as SJC bars.</p>
        <p>BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. BTC and ETH swing much more than gold.</p>
        <p>Rebalances when any asset drifts more than {RULES.driftBps / 100} points from its target (or a quarter of a small target, e.g. 2.5 points for a 10% holding), at most once an hour.</p>
        <p>No returns are promised. Prices can go down as well as up.</p>
      </div>
      <button className="btn" type="button" disabled={!choice} onClick={() => { savePreset(choice!); router.push("/approve"); }}>
        <span>Continue</span><span aria-hidden="true">→</span>
      </button>
    </Onboarding>
  );
}
