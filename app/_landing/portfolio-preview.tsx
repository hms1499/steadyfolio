"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { ASSETS, PRESETS, type PresetId } from "@/lib/config";

const names: Record<PresetId, string> = { defensive: "Defensive", balanced: "Balanced", growth: "Growth" };
const colors = { USDT: "#373a35", XAUT0: "#d9a441", WBTC: "#b8642b", WETH: "#5b6b8c", CELO: "#005fb0" };
const labels = { USDT: "USDT", XAUT0: "XAUt0", WBTC: "BTC", WETH: "ETH", CELO: "CELO" };

export default function PortfolioPreview() {
  const [preset, setPreset] = useState<PresetId>("defensive");
  const [manuallySelected, setManuallySelected] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (manuallySelected || preset === "growth" || motion.matches) return;

    const timer = window.setTimeout(() => {
      if (!motion.matches) setPreset(preset === "defensive" ? "balanced" : "growth");
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [preset, manuallySelected]);

  function selectPreset(id: PresetId) {
    setManuallySelected(true);
    setPreset(id);
  }

  const weights = ASSETS.map(asset => (PRESETS[preset][asset] ?? 0) / 100);
  return (
    <section className="sf-panel" id="presets" aria-labelledby="preview-title">
      <div className="sf-panelHead"><h2 id="preview-title">Portfolio preview</h2><small>Target allocation</small></div>
      <div className="sf-plot" aria-hidden="true">
        <div className="sf-stack">
          {ASSETS.map((asset, i) => (
            <div className="sf-plate" key={asset} style={{
              "--depth": weights[i] * 0.23 + "%", "--rise": weights.slice(i + 1).reduce((a, b) => a + b, 0) * 0.23 + (weights.length - i - 1) * 12 + "%",
              "--asset": colors[asset], zIndex: weights.length - i,
            } as CSSProperties}><i /><b /><span /></div>
          ))}
        </div>
      </div>
      <div className="sf-controls">
        <div className="sf-selector" role="group" aria-label="Preview a portfolio preset">
          {(Object.keys(names) as PresetId[]).map(id =>
            <button type="button" key={id} aria-pressed={preset === id} onClick={() => selectPreset(id)}>{names[id]}</button>
          )}
        </div>
        <dl className="sf-legend" aria-live={manuallySelected ? "polite" : "off"} aria-atomic="true">
          {ASSETS.map((asset, i) => <div key={asset}><dt><i style={{ background: colors[asset] }} />{labels[asset]}</dt><dd>{weights[i]}<small>%</small></dd></div>)}
        </dl>
      </div>
    </section>
  );
}
