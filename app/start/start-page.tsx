"use client";

import type { PasskeySigner } from "@altananetwork/sdk";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { altana, saveWallet, useWallet, useWallets, type StoredWallet } from "@/lib/altana/browser";
import { setupDestination } from "@/lib/altana/browser-setup";
import { short, usd, useHoldings } from "../_components/data";
import { Onboarding, PasskeySheet, errorText, unusedWallet } from "../_components/shell";
import { FORWARD } from "../_components/page-transition";

// The OS passkey picker shows this name: a date tells one wallet's passkey from another's.
const passkeyName = () => `Steadyfolio · ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;

function WalletRow({ w, current, disabled, onOpen }: { w: StoredWallet; current: boolean; disabled: boolean; onOpen: () => void }) {
  const { data } = useHoldings(w.address, 60_000);
  return (
    <button type="button" className="opt" aria-current={current || undefined} disabled={disabled} onClick={onOpen}>
      <span className="opt-head">
        <span className="opt-name">{short(w.address)}</span>
        {current && <span className="eyebrow">Current</span>}
      </span>
      <span className="muted" style={{ fontSize: 12 }}>{data ? `${usd(data.totalUsd)} in this wallet` : "Reading balance…"}</span>
    </button>
  );
}

/** 10.1 Create wallet, or open the current wallet (others come back through their passkey). `pick` (the /wallets route) never opens
 * the current wallet by itself: separate routes, because the router keeps a visited page's state in a hidden Activity. */
export function StartPage({ pick = false }: { pick?: boolean }) {
  const router = useRouter();
  const wallet = useWallet();
  const wallets = useWallets();
  const [busy, setBusy] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // On /start the current wallet opens its dashboard without a click once its setup is done; any other state stays.
  const [checked, setChecked] = useState<string | null>(null);
  const checking = !!wallet && !pick && checked !== wallet.address;
  useEffect(() => {
    if (!wallet || pick) return;
    let alive = true;
    const done = () => { if (alive) setChecked(wallet.address); };
    setupDestination(wallet.address)
      .then(to => { if (alive && to === "/dashboard") router.replace(to); else done(); })
      .catch(done); // opening the wallet from the list retries and shows the error
    return () => { alive = false; };
  }, [wallet, pick, router]);

  async function run(text: string, fn: () => Promise<{ address: `0x${string}`; signer: PasskeySigner }>) {
    setError(null);
    setBusy(text);
    try {
      const r = await fn();
      saveWallet({ address: r.address, credential: r.signer.credential });
      router.push(await setupDestination(r.address), { transitionTypes: FORWARD });
    } catch (e) {
      // A passkey of a listed wallet that never transacted cannot be recovered, but the list already has it: open it.
      const known = wallets?.find(w => w.address.toLowerCase() === unusedWallet(e)?.toLowerCase());
      if (known) return open(known);
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }
  async function open(w: StoredWallet) {
    setError(null);
    setOpening(w.address);
    try {
      saveWallet(w);
      router.push(await setupDestination(w.address), { transitionTypes: FORWARD });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setOpening(null);
    }
  }
  const create = () => run("Create a passkey for your new wallet.", () => altana().createPasskeyWallet({ name: passkeyName() }));
  const recover = () => run("Pick the Steadyfolio passkey you saved before.", () => altana().recoverFromPasskey());
  const idle = !busy && !opening && !checking;

  // Only the current wallet is shown (several at once confused users); another wallet comes back through its passkey.
  if (wallet) return (
    <Onboarding step={1}>
      <span className="eyebrow">01 / Wallet</span>
      <h1 className="h">Your wallet</h1>
      <p>Open it to check your portfolio, add money or withdraw. To use another wallet, add it with its passkey or create a new one.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="wallets">
        <WalletRow w={wallet} current disabled={!idle} onOpen={() => open(wallet)} />
      </div>
      {(checking || opening) && <p className="muted" role="status">Opening your wallet…</p>}
      <div className="stack tight">
        <button className="btn ghost" type="button" disabled={!idle} onClick={create}>
          <span>Create a new wallet</span><span aria-hidden="true">+</span>
        </button>
        <button className="lnk" type="button" disabled={!idle} onClick={recover}>Add a wallet you already have</button>
      </div>
      <p className="micro">Celo mainnet · Altana passkey wallet</p>
      <PasskeySheet text={busy} />
    </Onboarding>
  );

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
      <div className="stack tight">
        <button className="btn" type="button" disabled={wallets === undefined || !!busy} onClick={create}>
          <span>Create wallet with your passkey</span><span aria-hidden="true">→</span>
        </button>
        <button className="lnk" type="button" disabled={!!busy} onClick={recover}>I already have a Steadyfolio wallet</button>
      </div>
      <p className="micro">Celo mainnet · Altana passkey wallet</p>
      <PasskeySheet text={busy} />
    </Onboarding>
  );
}
