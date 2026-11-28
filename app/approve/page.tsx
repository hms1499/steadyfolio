"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { altana, signerOf, usePreset, useWallet } from "@/lib/altana/browser";
import { onboard } from "@/lib/altana/onboard";
import { PRESETS, RULES } from "@/lib/config";
import { useHoldings, usd } from "../_components/data";
import { Onboarding, PasskeySheet, errorText } from "../_components/shell";

const post = async (url: string, body: unknown) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};

// 10.4 Permission review, grant, activate
export default function Approve() {
  const router = useRouter();
  const wallet = useWallet();
  const preset = usePreset();
  const { data } = useHoldings(wallet?.address, 30_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (wallet === null) router.replace("/");
    else if (wallet && preset !== undefined && !(preset && Object.hasOwn(PRESETS, preset))) router.replace("/plan");
  }, [wallet, preset, router]);

  const dailyCap = data ? usd((data.totalUsd * RULES.capShareBps) / 10000) : "50% of your portfolio";
  async function grant() {
    if (!wallet || !preset) return;
    setError(null);
    setWorking(true);
    try {
      const client = altana();
      const signer = signerOf(wallet);
      const w = { address: wallet.address };
      await onboard({
        wallet: wallet.address, preset, api: post, step: setBusy,
        execute: (calls) => client.execute({ wallet: w, signer, calls }),
        grant: (g) => client.grantSession({ wallet: w, signer, ...g }),
      });
      router.push("/dashboard");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
      setWorking(false);
    }
  }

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
      <p className="micro">Your device will ask you to confirm 2–3 times: approvals + daily limits, then the session. Each step pays a one-time Altana registration fee of about 8.5 CELO (≈ $0.50) from your wallet.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" type="button" disabled={!wallet || !preset || working} onClick={grant}>
        <span>{working ? "Working…" : "Grant access"}</span><span aria-hidden="true">→</span>
      </button>
      <PasskeySheet text={busy} />
    </Onboarding>
  );
}
