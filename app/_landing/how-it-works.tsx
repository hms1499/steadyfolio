"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatUnits } from "viem";
import { ASSETS, ONBOARDING_CELO, PRESETS, RULES } from "@/lib/config";

const colors = { USDT: "#373a35", XAUT0: "#d9a441", WBTC: "#b8642b", WETH: "#5b6b8c", CELO: "#005fb0" };
const AT = [0, 1700, 3400, 5100, 7900]; // when each step lights up; 4 = all done

export type Step = { title: string; body: ReactNode };

const visuals: ReactNode[] = [
  <div className="sf-v1" key="1">
    {Object.entries(PRESETS).map(([id, t]) => (
      <div key={id} className={id === "balanced" ? "sf-pick" : undefined}>
        {ASSETS.map(a => <span key={a} style={{ width: `${(t[a] ?? 0) / 100}%`, background: colors[a] }} />)}
      </div>
    ))}
  </div>,
  <div className="sf-v2" key="2"><div className="sf-wallet" /><span className="sf-coin">{RULES.minPortfolioUsd} USDT</span><span className="sf-coin">{formatUnits(ONBOARDING_CELO, 18)} CELO</span></div>,
  <div className="sf-v3" key="3"><div><i />{RULES.sessionDays}-day session</div><div><i />Guard + daily limit</div></div>,
  <div className="sf-v4" key="4">
    {ASSETS.map(a => <span key={a} className={a === "XAUT0" ? "sf-g" : undefined} style={{ height: (PRESETS.balanced[a] ?? 0) / 100 * 1.4, background: colors[a] }} />)}
    <i className="sf-tgt" /><i className="sf-px" />
  </div>,
];

/** The four setup steps, lit one after another along a rail each time the section comes into view. */
export default function HowItWorks({ steps }: { steps: Step[] }) {
  const [step, setStep] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timers: number[] = [];
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      timers = [window.setTimeout(() => setStep(AT.length - 1), 0)];
      return clear;
    }
    const io = new IntersectionObserver(([e]) => {
      clear();
      timers = e.isIntersecting ? AT.map((ms, i) => window.setTimeout(() => setStep(i), ms)) : [window.setTimeout(() => setStep(-1), 0)];
    }, { threshold: 0.4 });
    if (ref.current) io.observe(ref.current);
    return () => { io.disconnect(); clear(); };
  }, []);

  return (
    <div className="sf-flowSteps" ref={ref}>
      <div className="sf-rail" aria-hidden="true" style={{ "--p": `${step <= 0 ? 0 : Math.min(step, 3) / 3 * 100}%` } as CSSProperties}><i /></div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.title} className={i < step ? "sf-done" : i === step ? "sf-on" : undefined}>
            <div className="sf-vig" aria-hidden="true">{visuals[i]}</div>
            <span className="sf-n">{i + 1}</span>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
