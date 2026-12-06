"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { useWallet } from "@/lib/altana/browser";
import { RULES } from "@/lib/config";
import { celoText, fromCeloFees } from "@/lib/rebalance/fees";
import { amount, depositOk, usd, useHoldings } from "../_components/data";
import { Onboarding } from "../_components/shell";
import { FORWARD } from "../_components/page-transition";

// 10.2 Deposit
export default function Deposit() {
  const router = useRouter();
  const wallet = useWallet();
  const { data, error } = useHoldings(wallet?.address);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (wallet === null) router.replace("/start"); }, [wallet, router]);

  // Plain address: exchange withdrawal scanners accept it, unlike ethereum: URIs.
  const qr = useMemo(() => wallet && "data:image/svg+xml;utf8," + encodeURIComponent(
    renderSVG(wallet.address, { border: 2, blackColor: "#322e25", whiteColor: "#fff7e9" })), [wallet]);
  const { value: valueOk, celo: celoOk } = depositOk(data);
  const needs = fromCeloFees(data?.celoFees);
  const copy = async () => {
    if (!wallet) return;
    await navigator.clipboard.writeText(wallet.address);
    setCopied(true);
  };

  return (
    <Onboarding step={2}>
      <span className="eyebrow">02 / Deposit</span>
      <h1 className="h">Your wallet is ready. Add USDT and CELO.</h1>
      <div className="card">
        <div className="bar"><span><b>&gt;_</b> your.wallet</span><span className="micro">Celo · 42220</span></div>
        <div className="pad stack tight">
          {qr && <Image className="qr" src={qr} alt="QR code of your wallet address" width={168} height={168} unoptimized />}
          <p className="addr">{wallet?.address ?? "…"}</p>
          <button className="btn ghost compact" type="button" onClick={copy} disabled={!wallet}>
            <span>{copied ? "Copied" : "Copy address"}</span><span aria-hidden="true">⧉</span>
          </button>
        </div>
      </div>
      <div className="card">
        <div className="row start"><span className="eyebrow">1</span><span>Send at least 30 USDT from your exchange to this address. When withdrawing, pick the <b>Celo network</b>. You can add more anytime.</span></div>
        <div className="row start"><span className="eyebrow">2</span><span>{needs ? <>Add at least about {celoText(needs.setupWei)} CELO. Setup pays about {celoText(needs.setupFeeWei)} CELO in</> : <>Add CELO for</>} two one-time Altana registration fees ($0.50 each, paid in CELO) for your wallet and the agent&apos;s access. Before access ends, the dashboard tells you how much CELO a renewal needs.</span></div>
        <div className="row start"><span className="eyebrow">3</span><span>Send only USDT and CELO. Other tokens are not counted.</span></div>
      </div>
      <div className="card" aria-live="polite">
        <div className="bar"><span className="micro">Onchain balance</span><span className="micro">{data ? "checking every 10 s" : "reading…"}</span></div>
        <div className="row"><span>Value ≥ ${RULES.minPortfolioUsd}</span><span className="inline">{usd(data?.totalUsd ?? 0)}<span className={`chip ${valueOk ? "ok" : ""}`}>{valueOk ? "OK" : "WAITING"}</span></span></div>
        <div className="row"><span>{needs ? `CELO ≥ ${celoText(needs.setupWei)}` : data ? "Couldn't read Altana's fee, retrying…" : "CELO"}</span><span className="inline">{amount(data, "CELO").toFixed(3)}<span className={`chip ${celoOk ? "ok" : ""}`}>{celoOk ? "OK" : "WAITING"}</span></span></div>
      </div>
      {error && <p className="error" role="alert">Could not read balances: {error}. Retrying.</p>}
      <button className="btn" type="button" disabled={!valueOk || !celoOk} onClick={() => router.push("/plan", { transitionTypes: FORWARD })}>
        <span>Continue</span><span aria-hidden="true">→</span>
      </button>
    </Onboarding>
  );
}
