"use client";

import type { PasskeySigner } from "@altananetwork/sdk";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { altana, saveWallet, useWallet } from "@/lib/altana/browser";
import { setupDestination } from "@/lib/altana/browser-setup";
import { Onboarding, PasskeySheet, errorText } from "../_components/shell";
import { FORWARD } from "../_components/page-transition";

// 10.1 Create wallet
export default function Home() {
  const router = useRouter();
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A wallet that already finished setup opens its dashboard without a click; any other state keeps this page.
  const [checked, setChecked] = useState<string | null>(null);
  const checking = !!wallet && checked !== wallet.address;
  useEffect(() => {
    if (!wallet) return;
    let alive = true;
    const done = () => { if (alive) setChecked(wallet.address); };
    setupDestination(wallet.address)
      .then(to => { if (alive && to === "/dashboard") router.replace(to); else done(); })
      .catch(done); // the Continue button retries and shows the error
    return () => { alive = false; };
  }, [wallet, router]);

  async function run(text: string, fn: () => Promise<{ address: `0x${string}`; signer: PasskeySigner }>) {
    setError(null);
    setBusy(text);
    try {
      const r = await fn();
      saveWallet({ address: r.address, credential: r.signer.credential });
      router.push(await setupDestination(r.address), { transitionTypes: FORWARD });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }
  async function resume() {
    if (!wallet) return;
    setBusy("Checking your wallet setup.");
    setError(null);
    try { router.push(await setupDestination(wallet.address), { transitionTypes: FORWARD }); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  }
  const create = () => run("Create a passkey for your new wallet.", () => altana().createPasskeyWallet({ name: "Steadyfolio" }));
  const recover = () => run("Pick the Steadyfolio passkey you saved before.", () => altana().recoverFromPasskey());

  return (
    <Onboarding step={1}>
      <span className="eyebrow">01 / Create wallet</span>
      <h1 className="h">Create your passkey wallet</h1>
      <p>An agent that rebalances your USDT · gold · BTC · ETH portfolio inside your own passkey wallet on Celo.</p>
      <div className="card">
        <div className="row start"><span className="eyebrow">[01]</span><span>Funds stay in your wallet. The agent can&apos;t withdraw them.</span></div>
        <div className="row start"><span className="eyebrow">[02]</span><span>The agent can only swap through a guard contract, with daily limits.</span></div>
        <div className="row start"><span className="eyebrow">[03]</span><span>Stop it and revoke access with one confirmation.</span></div>
        <div className="row start"><span className="eyebrow">[04]</span><span>Your passkey is the only key to this wallet. Keep it in a synced password manager (iCloud Keychain or Google Password Manager) so you can sign in on a new device.</span></div>
      </div>
      <p className="muted"><b style={{ color: "var(--fg)" }}>No promised returns.</b> Rebalancing keeps the risk level you chose; it does not guarantee profit. Steadyfolio is experimental and unaudited, so start small.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {wallet ? (
        <div className="stack tight">
          <button className="btn" type="button" disabled={!!busy || checking} onClick={resume}>
            <span>{checking ? "Opening your wallet…" : `Continue with ${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}`}</span><span aria-hidden="true">→</span>
          </button>
          <button className="lnk" type="button" onClick={create}>Create a different wallet</button>
        </div>
      ) : (
        <div className="stack tight">
          <button className="btn" type="button" disabled={wallet === undefined || !!busy} onClick={create}>
            <span>Create wallet with your passkey</span><span aria-hidden="true">→</span>
          </button>
          <button className="lnk" type="button" disabled={!!busy} onClick={recover}>I already have a Steadyfolio wallet</button>
        </div>
      )}
      <p className="micro">Celo mainnet · Altana passkey wallet</p>
      <PasskeySheet text={busy} />
    </Onboarding>
  );
}
