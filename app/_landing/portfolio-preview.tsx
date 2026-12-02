"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { ASSETS, PRESETS, type PresetId } from "@/lib/config";

const names: Record<PresetId, string> = { defensive: "Defensive", balanced: "Balanced", growth: "Growth" };
// Plate geometry (landing.css, % of the stack box): a top face spans 43%..83%, a plate is 0.23% thick per weight
// point. Shift every plate down by BASE (room under the lowest plate) and space them by GAP, both fitted to the
// presets, so the top plate never leaves the box however many assets there are.
const THICK = 0.23;
const last = ASSETS.length - 1;
const BASE = 99 - 83 - Math.max(...Object.values(PRESETS).map(t => (t[ASSETS[last]] ?? 0) / 100 * THICK));
const GAP = last ? Math.min(12, (43 + BASE - 1 - Math.max(...Object.values(PRESETS).map(t => (100 - (t[ASSETS[0]] ?? 0) / 100) * THICK))) / last) : 0;

const colors = { USDT: "#373a35", XAUT0: "#d9a441", WBTC: "#b8642b", WETH: "#5b6b8c", CELO: "#005fb0" };
const labels = { USDT: "USDT", XAUT0: "Gold", WBTC: "BTC", WETH: "ETH", CELO: "CELO" };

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
              "--depth": weights[i] * THICK + "%", "--rise": weights.slice(i + 1).reduce((a, b) => a + b, 0) * THICK + (weights.length - i - 1) * GAP - BASE + "%",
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
