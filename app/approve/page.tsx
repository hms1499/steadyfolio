"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { usePreset, useWallet } from "@/lib/altana/browser";
import { awaitingConfirmation, changeSetup, getBrowserSetup, type BrowserSetup } from "@/lib/altana/browser-setup";
import { PRESETS, RULES } from "@/lib/config";
import { celoText, fromCeloFees } from "@/lib/rebalance/fees";
import { depositOk, useHoldings, usd } from "../_components/data";
import { Onboarding, PasskeySheet, errorText } from "../_components/shell";
import { BACK, FORWARD } from "../_components/page-transition";

// 10.4 Permission review, grant, activate
export default function Approve() {
  const router = useRouter();
  const wallet = useWallet();
  const preset = usePreset();
  const { data } = useHoldings(wallet?.address, 30_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<BrowserSetup | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [revision, setRevision] = useState(0);
  // Set while a signed step is still landing on Celo: once it lands with nothing left to sign, setup finishes by itself.
  const finishWhenLanded = useRef(false);
  useEffect(() => {
    if (wallet === null) router.replace("/start");
    if (!wallet) return;
    let alive = true;
    getBrowserSetup(wallet.address).then(async state => {
      const waitingForSignature = "snapshot" in state && await awaitingConfirmation(state.snapshot);
      if (!alive) return;
      setSetup(state);
      setWaiting(waitingForSignature);
      if (waitingForSignature) finishWhenLanded.current = true;
      else if (finishWhenLanded.current && "snapshot" in state) {
        finishWhenLanded.current = false;
        const s = state.snapshot;
        if (state.status === "pending" && s.grant === "valid" && s.limitsMatch && !s.missingApprovals.length && !s.expired) run(false);
      }
      if (state.status === "none" && preset !== undefined && !(preset && Object.hasOwn(PRESETS, preset))) router.replace("/plan");
    }).catch(e => { if (alive) { setSetup(null); setError(errorText(e)); } });
    return () => { alive = false; };
  }, [wallet, preset, router, revision]); // eslint-disable-line react-hooks/exhaustive-deps -- run only reads current state
  // A fresh setup needs the deposit first; a started one has already spent CELO on fees, so it is never sent back.
  useEffect(() => {
    const ok = depositOk(data);
    if (setup?.status === "none" && data && !(ok.value && ok.celo)) router.replace("/deposit");
  }, [setup, data, router]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setRevision(n => n + 1), 5000);
    return () => clearTimeout(timer);
  }, [waiting, revision]);

  const snapshot = setup && "snapshot" in setup ? setup.snapshot : null;
  const needs = fromCeloFees(data?.celoFees);
  const dailyCap = snapshot ? usd(Number(snapshot.maxNotionalPerDayUsdt) / 1e6)
    : data ? usd((data.totalUsd * RULES.capShareBps) / 10000) : "50% of your portfolio";
  async function run(removing: boolean) {
    if (!wallet || working) return;
    setError(null);
    setWorking(true);
    try {
      const destination = await changeSetup(wallet, preset, removing, setBusy);
      if (removing && destination === "/start") setRemoved(true);
      else router.replace(destination, { transitionTypes: FORWARD });
    }
    catch (e) {
      const text = errorText(e);
      // A step that is signed but not visible yet is not an error: the page re-checks until it lands.
      // Show the waiting status at once: the last snapshot still asks for the step just signed until the re-check returns.
      if (/^(Waiting for|A signed step)/.test(text)) { finishWhenLanded.current = true; setWaiting(true); }
      else setError(text);
    }
    finally { setWorking(false); setBusy(null); setRevision(n => n + 1); }
  }
  const closing = setup?.status === "closing";
  const blocked = closing || snapshot?.expired || snapshot?.grant === "mismatch";
  const statusText = waiting ? "Waiting for your last confirmation to land on Celo. This page checks again every few seconds."
    : closing ? "Removal is in progress. Continue to remove the remaining permissions."
    : snapshot?.expired ? "Setup expired. Remove the remaining access before starting again."
    : snapshot?.grant === "mismatch" ? "A session exists with different permissions. Steadyfolio has not activated the agent. Remove this access."
    : snapshot?.grant === "valid" ? "Your session is already granted. Continue to finish setup."
    : snapshot?.grant === "wildcard" ? "Your session is granted. One more passkey step allows the guard and limits the session to it."
    : snapshot ? "Setup is saved. Continue to approve the remaining permissions." : null;
  if (removed) return (
    <Onboarding step={4}>
      <h1 className="h">Setup access removed</h1>
      <p role="status">The session and guard approvals for this setup have been cleared. Your assets remain in your wallet.</p>
      <Link className="btn" href="/start" transitionTypes={BACK}>Back to wallet</Link>
    </Onboarding>
  );
  return (
    <Onboarding step={4}>
      <span className="eyebrow">04 / Grant agent access</span>
      <h1 className="h">What can the agent do?</h1>
      <div className="card">
        <div className="bar"><span className="micro">Can</span><span className="micro">{RULES.sessionDays}-day session</span></div>
        <div className="row start"><span className="eyebrow">+</span><span>Swap between USDT, gold, BTC and ETH inside your own wallet, only through the guard contract.</span></div>
        <div className="row start"><span className="eyebrow">+</span><span>Sell CELO above the {needs ? `${celoText(needs.keepWei)} CELO` : "amount"} it keeps for renewal fees. It never buys CELO.</span></div>
        <div className="row start"><span className="eyebrow">+</span><span>Trade up to {dailyCap} per day, at most {RULES.maxSwapsPerDay} swaps per day.</span></div>
        <div className="row start"><span className="eyebrow">+</span><span>Swapped funds always come back to your wallet. Access expires automatically after {RULES.sessionDays} days.</span></div>
      </div>
      <div className="card">
        <div className="bar"><span className="micro">Cannot</span><span className="micro">enforced onchain</span></div>
        <div className="row start"><span style={{ color: "var(--danger)" }}>×</span><span>Send or withdraw funds out of your wallet.</span></div>
        <div className="row start"><span style={{ color: "var(--danger)" }}>×</span><span>Call any other contract or function.</span></div>
        <div className="row start"><span style={{ color: "var(--danger)" }}>×</span><span>Raise its own limits.</span></div>
      </div>
      <p className="muted" style={{ fontSize: 12 }}>Every swap must stay close to the 30-minute average price. If the price is off, the swap is cancelled and retried an hour later.</p>
      <p className="micro">You&apos;ll confirm with your passkey twice: first grant the agent&apos;s access, then one confirmation allows the guard, sets its daily limits and locks the access to the guard only. {needs ? `Setup pays Altana about ${celoText(needs.setupFeeWei)} CELO in two registration fees.` : "Setup pays Altana two $0.50 registration fees in CELO."} You can return here to finish setup.</p>
      <details>
        <summary className="micro">Technical details</summary>
        <p className="micro">Altana&apos;s SDK adds an any-function permission on its Orchestrator contract to every session. The second confirmation removes it (<code>setCanExecute(…, false)</code>) in the same batch as the guard approvals. Steadyfolio checks the session&apos;s permissions on-chain before activation; if anything else differs, setup stops and you can revoke access.</p>
      </details>
      {statusText && <p role="status">{statusText}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!blocked && <button className="btn" type="button" disabled={!setup || working || waiting} onClick={() => run(false)}>
        <span>{working ? "Working…" : setup?.status === "active" ? "Open dashboard" : snapshot ? "Continue setup" : "Grant access"}</span><span aria-hidden="true">→</span>
      </button>}
      {snapshot && <button className="btn ghost" type="button" disabled={working || waiting} onClick={() => run(true)}>
        <span>{closing ? "Continue removing access" : "Remove setup access"}</span>
      </button>}
      {(snapshot || error) && <button className="lnk" type="button" disabled={working} onClick={() => { setError(null); setRevision(n => n + 1); }}>Check status again</button>}
      <PasskeySheet text={busy} />
    </Onboarding>
  );
}
