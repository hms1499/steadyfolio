import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { formatUnits } from "viem";
import { SIGNED_TEXT } from "@/lib/altana/browser";
import { ONBOARDING_CELO, RULES } from "@/lib/config";
import { STEPS } from "./steps";
import ThemeToggle from "./theme-toggle";
import { BACK } from "./page-transition";

export function TopBar({ right }: { right?: ReactNode }) {
  return (
    <header className="top" style={{ viewTransitionName: "site-header" }}>
      <Link href="/" className="logo" aria-label="Steadyfolio home" transitionTypes={BACK}>
        <Image src="/steadyfolio-mark.svg" width={32} height={32} alt="" />
        <b>STEADYFOLIO</b>
      </Link>
      <div className="inline">{right}<ThemeToggle /></div>
    </header>
  );
}

/** Onboarding frame: mobile progress segments, desktop step rail, Back to the previous step. */
export function Onboarding({ step, wide, children }: { step: 1 | 2 | 3 | 4; wide?: boolean; children: ReactNode }) {
  // Step 01 goes back to the home page, so every step starts at the same height.
  const prev = step > 1 ? STEPS[step - 2] : { href: "/" };
  return (
    <>
      <TopBar right={<span className="eyebrow">[ 0{step} / 04 ]</span>} />
      <div className="segs" aria-hidden="true">{STEPS.map((s, i) => <span key={s.href} className={i < step ? "on" : ""} />)}</div>
      <div className="onb">
        <aside className="rail" style={{ viewTransitionName: "onb-rail" }}>
          <div>
            <span className="eyebrow">Set up · 4 steps · about 3 min</span>
            <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>You can go back to any finished step.</p>
          </div>
          <nav aria-label="Setup steps">
            {STEPS.map((s, i) => {
              const n = i + 1;
              const body = (<><span className="n">{n < step ? "✓" : `0${n}`}</span><span><b style={{ fontWeight: 600 }}>{s.title}</b><br /><span style={{ fontSize: 12 }}>{s.sub}</span></span></>);
              return n < step
                ? <Link key={s.href} href={s.href} className="step done" style={{ textDecoration: "none" }} transitionTypes={BACK}>{body}</Link>
                : <div key={s.href} className="step" aria-current={n === step ? "step" : undefined}>{body}</div>;
            })}
          </nav>
          <div className="card">
            <div className="bar"><span className="micro">What you need</span></div>
            <div className="row start"><span style={{ color: "var(--spot)" }}>→</span><span>At least {RULES.minPortfolioUsd} USDT, on the Celo network</span></div>
            <div className="row start"><span style={{ color: "var(--spot)" }}>→</span><span>About {formatUnits(ONBOARDING_CELO, 18)} CELO for one-time setup fees</span></div>
            <div className="row start"><span style={{ color: "var(--spot)" }}>→</span><span>Face ID, Touch ID or Windows Hello</span></div>
          </div>
          <p className="muted" style={{ fontSize: 12 }}>Non-custodial: your funds never leave your own wallet. No returns are promised.</p>
        </aside>
        <main className={wide ? "page stack onb-wide" : "page stack"}>
          <div><Link href={prev.href} className="back" transitionTypes={BACK}><span aria-hidden="true">←</span>Back</Link></div>
          {children}
        </main>
      </div>
    </>
  );
}

/** Shown while the OS passkey prompt is open. */
export function PasskeySheet({ text }: { text: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<Element | null>(null);
  const open = !!text;
  // aria-modal: focus moves into the sheet while it is open, then back to the control that opened it. That control is
  // disabled in the same render, which drops its focus, so it is remembered on focusin rather than read on open.
  useEffect(() => {
    const seen = (e: FocusEvent) => { if (!box.current?.contains(e.target as Node)) trigger.current = e.target as Element; };
    document.addEventListener("focusin", seen);
    return () => document.removeEventListener("focusin", seen);
  }, []);
  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    return () => {
      const prev = trigger.current; // re-enabled by the render that closes the sheet
      requestAnimationFrame(() => { if (prev instanceof HTMLElement && prev.isConnected && document.activeElement === document.body) prev.focus(); });
    };
  }, [open]);
  if (!text) return null;
  const signed = text === SIGNED_TEXT;
  return (
    <div className="sheet">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={signed ? "Waiting for Celo" : "Passkey confirmation"} aria-describedby="passkey-step">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true" style={{ color: "var(--spot)" }}>
          <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" /><path d="M9 9v2M15 9v2M12 9v4h-1M9 16c1.7 1.2 4.3 1.2 6 0" />
        </svg>
        <span className="micro">Passkey · Altana</span>
        <b className="opt-name">{signed ? "Confirmed on your device" : "Confirm on your device"}</b>
        <span id="passkey-step" className="muted fine" aria-live="polite">{text}</span>
        <div className="loader" />
      </div>
    </div>
  );
}

/** The wallet of a picked passkey that the SDK cannot recover: it never made a transaction, so its key is not on-chain. */
export function unusedWallet(e: unknown): `0x${string}` | null {
  const m = (e instanceof Error ? e.message : String(e)).match(/resolves to wallet (0x[0-9a-fA-F]{40}), but that wallet has no keys/);
  return m ? (m[1] as `0x${string}`) : null;
}

export function errorText(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  const unused = unusedWallet(e);
  if (unused)
    return `This passkey belongs to wallet ${unused.slice(0, 6)}…${unused.slice(-4)}, which has not made a transaction yet, so it cannot be added from its passkey. If it is in your list, open it there.`;
  if ((e instanceof Error && e.name === "NotAllowedError") || /timed out or was not allowed/i.test(message))
    return "Passkey confirmation was cancelled or timed out. Nothing was signed. Try again when you're ready.";
  if (message === "below_minimum")
    return `Your wallet holds less than the $${RULES.minPortfolioUsd} minimum. Add funds on the Deposit step, then continue.`;
  return message.split("\n")[0].slice(0, 300);
}
