"use client";

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import { ASSETS, PRESETS, RULES, type AssetId, type PresetId } from "@/lib/config";
import { bandBps } from "@/lib/rebalance/weights";
import { driftedWeights, rebalanceSteps, type Weights } from "./demo";

type Phase = "idle" | "drift" | "manual" | "swap1" | "swap2" | "settled";
type State = { preset: PresetId; move: number; phase: Phase; touched: boolean };

const names: Record<PresetId, string> = { defensive: "Defensive", balanced: "Balanced", growth: "Growth" };
const colors: Record<AssetId, string> = { USDT: "var(--usdt)", XAUT0: "#d9a441", WBTC: "#b8642b", WETH: "#5b6b8c", CELO: "#005fb0" };
const labels: Record<AssetId, string> = { USDT: "USDT", XAUT0: "Gold", WBTC: "BTC", WETH: "ETH", CELO: "CELO" };
const AUTO_MOVE = 35; // the gold rally the example plays: enough to push Balanced gold past its 5-point band

// Plate geometry (landing.css, % of the stack box): a top face spans 43%..83%, a plate is 0.23% thick per weight
// point. Shift every plate down by BASE (room under the lowest plate) and space them by GAP, both fitted to the
// presets, so the top plate never leaves the box however many assets there are.
const THICK = 0.23;
const last = ASSETS.length - 1;
const BASE = 99 - 83 - Math.max(...Object.values(PRESETS).map(t => (t[ASSETS[last]] ?? 0) / 100 * THICK));
const GAP = last ? Math.min(12, (43 + BASE - 1 - Math.max(...Object.values(PRESETS).map(t => (100 - (t[ASSETS[0]] ?? 0) / 100) * THICK))) / last) : 0;
const rises = (w: Weights) => ASSETS.map((_, i) => ASSETS.slice(i + 1).reduce((s, b) => s + w[b] / 100, 0) * THICK + (last - i) * GAP - BASE);
const faceY = (w: Weights, a: AssetId) => 63 - rises(w)[ASSETS.indexOf(a)]; // middle of the plate's top face
const DX = [-26, 16, -10, 24, -18, 8];

const join = (xs: AssetId[]) => { const n = xs.map(a => labels[a]); return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0]; };
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}%`;

export default function RebalanceDemo() {
  const [s, setS] = useState<State>({ preset: "balanced", move: 0, phase: "idle", touched: false });
  const panel = useRef<HTMLElement>(null);
  const timers = useRef<number[]>([]);
  const reduce = useRef(false);
  const patch = (p: Partial<State>) => setS(x => ({ ...x, ...p }));
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const seq = (steps: [number, Partial<State>][]) => { clear(); timers.current = steps.map(([ms, p]) => window.setTimeout(() => patch(p), ms)); };
  const play = () => reduce.current
    ? (clear(), patch({ phase: "manual", move: AUTO_MOVE }))
    : seq([[0, { phase: "idle", move: 0 }], [1500, { phase: "drift", move: AUTO_MOVE }], [3400, { phase: "swap1" }], [4700, { phase: "swap2" }], [6000, { phase: "settled", move: 0 }]]);
  const rebalance = () => reduce.current
    ? (clear(), patch({ phase: "settled", move: 0 }))
    : seq([[0, { phase: "swap1" }], [1300, { phase: "swap2" }], [2600, { phase: "settled", move: 0 }]]);

  // The example plays each time the panel comes into view, until the visitor takes over.
  const onSeen = useEffectEvent((visible: boolean) => {
    if (s.touched) return;
    if (visible) play();
    else { clear(); patch({ phase: "idle", move: 0 }); }
  });
  useEffect(() => {
    reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce.current || !panel.current) return;
    const io = new IntersectionObserver(([e]) => onSeen(e.isIntersecting), { threshold: 0.35 });
    io.observe(panel.current);
    return () => { io.disconnect(); clear(); };
  }, []);

  const t = PRESETS[s.preset];
  const D = driftedWeights(t, s.move);
  const { outOfBand, sells, buys, afterSells } = rebalanceSteps(t, D);
  const T = driftedWeights(t, 0);
  const W = { idle: T, settled: T, drift: D, manual: D, swap1: afterSells, swap2: T }[s.phase];
  const r = rises(W);

  const fly = (from: AssetId, to: AssetId, w: Weights, color: string, offset: number) => {
    const asset = from === "USDT" ? to : from;
    const n = Math.min(6, Math.max(3, Math.round(Math.abs(D[asset] - T[asset]) / 100 * 1.2)));
    return Array.from({ length: n }, (_, j) => ({
      "--fy": `${faceY(w, from).toFixed(1)}%`, "--ty": `${faceY(w, to).toFixed(1)}%`, "--dx": `${DX[j]}%`, "--ex": `${DX[j] / 4}%`,
      "--c": color, animationDelay: `${offset + j * 70}ms`,
    }) as CSSProperties);
  };
  const wave = s.phase === "swap1" ? sells.flatMap((a, k) => fly(a, "USDT", D, colors[a], k * 160))
    : s.phase === "swap2" ? buys.flatMap((a, k) => fly("USDT", a, afterSells, colors.USDT, k * 160)) : [];

  const mv = signed(s.move);
  const status = {
    idle: "On target. Drag the gold price to see when the agent acts.",
    drift: "", manual: "",
    swap1: sells.length ? `The agent sells ${join(sells)} for USDT through the guard.` : "USDT is over target, so it pays for the buys.",
    swap2: buys.length ? `Then it buys ${join(buys)} with USDT, inside your daily swap limit.` : "The proceeds stay in USDT.",
    settled: "Back on target. The agent rebalances at most once an hour.",
  }[s.phase] || (outOfBand.length
    ? `Gold price ${mv}. ${join(outOfBand)} ${outOfBand.length > 1 ? "are" : "is"} now outside the band, so the agent rebalances at its next check.`
    : `Gold price ${mv}. Every asset is still inside its band, so the agent leaves the portfolio alone.`);
  const onTarget = s.phase === "idle" || s.phase === "settled";
  const busy = s.phase === "drift" || s.phase === "swap1" || s.phase === "swap2";
  const manual = s.phase === "manual";

  return (
    <section className="sf-demo" id="demo" ref={panel} aria-labelledby="demo-title">
      <div className="sf-demoHead">
        <h2 id="demo-title">See the agent rebalance <span className="sf-tag">Simulation</span></h2>
        <div className="sf-seg" role="group" aria-label="Preset">
          {(Object.keys(names) as PresetId[]).map(id =>
            <button type="button" key={id} aria-pressed={s.preset === id} onClick={() => { clear(); patch({ preset: id, phase: "idle", move: 0, touched: true }); }}>{names[id]}</button>)}
        </div>
      </div>
      <p id="demo-status" className="sf-status" aria-live={s.touched ? "polite" : "off"}>{status}</p>
      <div className="sf-stage" data-phase={s.phase} aria-hidden="true">
        <div className="sf-stack">
          {ASSETS.map((a, i) => (
            <div className="sf-plate" key={a} style={{ "--depth": `${W[a] / 100 * THICK}%`, "--rise": `${r[i]}%`, "--asset": colors[a], zIndex: ASSETS.length - i } as CSSProperties}>
              <i /><b /><span />
            </div>
          ))}
          {wave.map((style, j) => <i className="sf-fly" key={`${s.phase}-${j}`} style={style} />)}
        </div>
      </div>
      <table className="sf-weights">
        <caption className="sf-sr">Current weight against target</caption>
        <tbody>
          {ASSETS.map(a => {
            const g = (W[a] - T[a]) / 100, b = bandBps(T[a]) / 100, out = outOfBand.includes(a) && (s.phase === "drift" || manual);
            return (
              <tr key={a} className={out ? "sf-out" : undefined}>
                <th scope="row"><i style={{ background: colors[a] }} />{labels[a]}</th>
                <td className="sf-now">{Math.round(W[a] / 100)}<small>%</small></td>
                <td className="sf-meter" style={{ "--m": `${Math.max(3, Math.min(97, 50 + g / 12 * 50))}%`, "--bl": `${50 - b / 12 * 50}%`, "--bw": `${b / 6 * 50}%` } as CSSProperties}>
                  <span className="sf-sr">{out ? "Outside" : "Inside"} its band of {b} points</span>
                  <span className="sf-zone" /><span className="sf-track" /><span className="sf-dot" />
                </td>
                <td className="sf-gap">{onTarget ? "" : `${g >= 0 ? "+" : "−"}${Math.abs(g).toFixed(1)} pts`}<span>target {T[a] / 100}%</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="sf-legend"><i aria-hidden="true" />Shaded: the band, {RULES.driftBps / 100} points either side of the target, or a quarter of a small target. Once any asset leaves it, the agent brings all four back to target.</p>
      <div className="sf-controls">
        <div className="sf-slider">
          <label htmlFor="gold-move">Gold price since last rebalance</label>
          <output htmlFor="gold-move">{s.move === 0 ? "0%" : mv}</output>
          <input id="gold-move" type="range" min={-40} max={40} step={5} value={s.move} aria-describedby="demo-status"
            onChange={e => { const v = Number(e.target.value); clear(); patch({ move: v, phase: v === 0 ? "idle" : "manual", touched: true }); }} />
        </div>
        <button type="button" className="sf-button" data-busy={busy || undefined} disabled={busy || (manual && outOfBand.length === 0)}
          onClick={() => manual ? rebalance() : play()}>
          {busy ? "Playing the example" : !manual ? "Replay the example" : outOfBand.length ? "Show the rebalance" : "Nothing to rebalance"}
        </button>
      </div>
    </section>
  );
}
