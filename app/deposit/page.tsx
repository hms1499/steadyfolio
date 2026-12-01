"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { useWallet } from "@/lib/altana/browser";
import { ONBOARDING_CELO, RULES, TOKENS } from "@/lib/config";
import { amount, raw, useHoldings } from "../_components/data";
import { Onboarding } from "../_components/shell";

const MIN_USDT_RAW = BigInt(RULES.minPortfolioUsd) * 10n ** BigInt(TOKENS.USDT.decimals);

// 10.2 Deposit
export default function Deposit() {
  const router = useRouter();
  const wallet = useWallet();
  const { data, error } = useHoldings(wallet?.address);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (wallet === null) router.replace("/"); }, [wallet, router]);

  // Plain address: exchange withdrawal scanners accept it, unlike ethereum: URIs.
  const qr = useMemo(() => wallet && "data:image/svg+xml;utf8," + encodeURIComponent(
    renderSVG(wallet.address, { border: 2, blackColor: "#322e25", whiteColor: "#fff7e9" })), [wallet]);
  const usdtOk = raw(data, "USDT") >= MIN_USDT_RAW;
  const celoOk = raw(data, "CELO") >= ONBOARDING_CELO;
  const copy = async () => {
    if (!wallet) return;
    await navigator.clipboard.writeText(wallet.address);
    setCopied(true);
  };

  return (
    <Onboarding step={2}>
      <span className="eyebrow">02 / Deposit</span>
      <h1 className="h">Your wallet is ready. Add USDT.</h1>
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
        <div className="row start"><span className="eyebrow">2</span><span>Add about 20 CELO (≈ $1.20). Setup uses about 17 CELO for two one-time Altana registration fees (your wallet and the agent&apos;s access); 1 CELO is then kept for fees and never sold.</span></div>
        <div className="row start"><span className="eyebrow">3</span><span>Send only USDT and CELO. Other tokens are not counted.</span></div>
      </div>
      <div className="card" aria-live="polite">
        <div className="bar"><span className="micro">Onchain balance</span><span className="micro">{data ? "checking every 10 s" : "reading…"}</span></div>
        <div className="row"><span>USDT ≥ 30</span><span className="inline">{amount(data, "USDT").toFixed(2)}<span className={`chip ${usdtOk ? "ok" : ""}`}>{usdtOk ? "OK" : "WAITING"}</span></span></div>
        <div className="row"><span>CELO ≥ 19</span><span className="inline">{amount(data, "CELO").toFixed(3)}<span className={`chip ${celoOk ? "ok" : ""}`}>{celoOk ? "OK" : "WAITING"}</span></span></div>
      </div>
      {error && <p className="error" role="alert">Could not read balances: {error}. Retrying.</p>}
      <button className="btn" type="button" disabled={!usdtOk || !celoOk} onClick={() => router.push("/plan")}>
        <span>Continue</span><span aria-hidden="true">→</span>
      </button>
    </Onboarding>
  );
}
