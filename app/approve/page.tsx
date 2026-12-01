"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePreset, useWallet } from "@/lib/altana/browser";
import { awaitingConfirmation, changeSetup, getBrowserSetup, type BrowserSetup } from "@/lib/altana/browser-setup";
import { PRESETS, RULES } from "@/lib/config";
import { useHoldings, usd } from "../_components/data";
import { Onboarding, PasskeySheet, errorText } from "../_components/shell";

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
  useEffect(() => {
    if (wallet === null) router.replace("/");
    if (!wallet) return;
    let alive = true;
    getBrowserSetup(wallet.address).then(async state => {
      const waitingForSignature = "snapshot" in state && await awaitingConfirmation(state.snapshot);
      if (!alive) return;
      setSetup(state);
      setWaiting(waitingForSignature);
      if (state.status === "none" && preset !== undefined && !(preset && Object.hasOwn(PRESETS, preset))) router.replace("/plan");
    }).catch(e => { if (alive) { setSetup(null); setError(errorText(e)); } });
    return () => { alive = false; };
  }, [wallet, preset, router, revision]);

  const snapshot = setup && "snapshot" in setup ? setup.snapshot : null;
  const dailyCap = snapshot ? usd(Number(snapshot.maxNotionalPerDayUsdt) / 1e6)
    : data ? usd((data.totalUsd * RULES.capShareBps) / 10000) : "50% of your portfolio";
  async function run(removing: boolean) {
    if (!wallet || working) return;
    setError(null);
    setWorking(true);
    try {
      const destination = await changeSetup(wallet, preset, removing, setBusy);
      if (removing && destination === "/") setRemoved(true);
      else router.replace(destination);
    }
    catch (e) { setError(errorText(e)); }
    finally { setWorking(false); setBusy(null); setRevision(n => n + 1); }
  }
  const closing = setup?.status === "closing";
  const blocked = closing || snapshot?.expired || snapshot?.grant === "mismatch";
  const statusText = waiting ? "A signed wallet step is awaiting confirmation. Check status again before continuing."
    : closing ? "Removal is in progress. Continue to remove the remaining permissions."
    : snapshot?.expired ? "Setup expired. Remove the remaining access before starting again."
    : snapshot?.grant === "mismatch" ? "A session exists with different permissions. Steadyfolio has not activated the agent. Remove this access."
    : snapshot?.grant === "valid" ? "Your session is already granted. Continue to finish setup."
    : snapshot?.grant === "wildcard" ? "Your session is granted. One more passkey step limits it to the guard contract."
    : snapshot?.limitsMatch && !snapshot.missingApprovals.length ? "Guard approvals are confirmed. The agent still needs a session grant."
    : snapshot ? "Setup is saved. Continue to approve the remaining permissions." : null;
  if (removed) return (
    <Onboarding step={4}>
      <h1 className="h">Setup access removed</h1>
      <p role="status">The session and guard approvals for this setup have been cleared. Your assets remain in your wallet.</p>
      <Link className="btn" href="/">Back to wallet</Link>
    </Onboarding>
  );
  return (
    <Onboarding step={4}>
      <span className="eyebrow">04 / Grant agent access</span>
      <h1 className="h">What can the agent do?</h1>
      <div className="card">
        <div className="bar"><span className="micro">Can</span><span className="micro">{RULES.sessionDays}-day session</span></div>
        <div className="row start"><span className="eyebrow">+</span><span>Swap between USDT, gold and CELO inside your own wallet, only through the guard contract.</span></div>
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
      <p className="micro">Altana&apos;s SDK adds a permission on its Orchestrator contract to every session. A final passkey step removes it, and Steadyfolio checks the permissions on-chain before activation. If anything else differs, setup stops and you can revoke access.</p>
      <p className="micro">Your passkey confirms guard approvals, the session grant and that final step. Each new registration costs about 8.5 CELO. You can return here to finish setup.</p>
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
