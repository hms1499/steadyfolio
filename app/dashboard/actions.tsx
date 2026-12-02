"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getAddress, isAddress } from "viem";
import { altana, signerOf, type StoredWallet } from "@/lib/altana/browser";
import { buildStopCalls, buildWithdrawCalls } from "@/lib/altana/client";
import { onboard } from "@/lib/altana/onboard";
import { ASSETS, GUARD_TOKENS, PRESETS, TOKENS, V1_TOKENS, type PresetId } from "@/lib/config";
import { ASSET_LABEL, usd } from "../_components/data";
import { PasskeySheet, errorText } from "../_components/shell";
import { moveBlocker } from "./summary";

type Hex = `0x${string}`;
type WithdrawPlan = { guard: Hex; usdt: Hex; transferUsdtRaw: string; sells: { path: Hex; amountIn: string; minOut: string; deadline: string }[] };

const api = async (url: string, body: unknown, method = "POST") => {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const must = async (p: ReturnType<typeof api>) => {
  const r = await p;
  if (r.status !== 200) throw new Error(String(r.json.error ?? `HTTP ${r.status}`));
  return r.json;
};
const WITHDRAW_ERRORS: Record<string, string> = {
  daily_limit: "That is more than the guard's daily limit allows today. Try a smaller amount or wait until tomorrow.",
  too_large: "Selling that much at once would move the price too far. Try a smaller amount.",
};

const mixText = (id: PresetId) => ASSETS.map((a) => `${(PRESETS[id][a] ?? 0) / 100}% ${ASSET_LABEL[a]}`).join(" · ");

// 10.6 Owner actions, split by dashboard section. Every on-chain step is the owner's own passkey-signed, pre-tagged batch.
export function OwnerActions(p: {
  part: "manage" | "withdraw" | "access"; wallet: StoredWallet; guard: Hex | null; preset: string; status: "active" | "paused" | "revoked"; sessionActive: boolean;
  sessionPublicKey: Hex | null; reload: () => void; legacy: boolean; celoRaw: bigint;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [preset, setPreset] = useState(p.preset);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<WithdrawPlan | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [copied, setCopied] = useState(false);

  const w = { address: p.wallet.address };
  const run = async (fn: () => Promise<string | void>) => {
    setError(null); setDone(null);
    try { const msg = await fn(); if (msg) setDone(msg); p.reload(); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const confirmed = (r: { status: string; transactionHash?: Hex }) => {
    if (r.status !== "CONFIRMED") throw new Error(`Transaction ${r.status.toLowerCase()}${r.transactionHash ? ` (${r.transactionHash})` : ""}`);
    return r.transactionHash;
  };

  const changePreset = () => run(async () => {
    await must(api("/api/portfolio", { preset }, "PATCH"));
    return "Portfolio changed. The agent moves toward the new mix on its next checks.";
  });

  // Same flow renews limits, or grants a fresh session after expiry/invalidation (activate without preset).
  const renew = (msg: string) => run(async () => {
    const client = altana(), signer = signerOf(p.wallet);
    await onboard({
      wallet: p.wallet.address, api, step: setBusy,
      execute: (calls) => client.execute({ wallet: w, signer, calls }),
      grant: (g) => client.grantSession({ wallet: w, signer, ...g }),
    });
    if (p.status !== "active") await must(api("/api/portfolio", { status: "active" }, "PATCH"));
    return msg;
  });
  const resume = () => run(async () => { await must(api("/api/portfolio", { status: "active" }, "PATCH")); return "Agent resumed."; });

  const toValid = isAddress(to, { strict: false }) && (() => { try { getAddress(to); return true; } catch { return false; } })();
  const review = () => run(async () => {
    setPlan(null);
    const r = await api("/api/withdraw-plan", { usd: Number(amount) });
    if (r.status !== 200) throw new Error(WITHDRAW_ERRORS[String(r.json.error)] ?? String(r.json.error ?? `HTTP ${r.status}`));
    setPlan(r.json as WithdrawPlan);
  });
  const withdraw = () => run(async () => {
    if (!plan) return;
    const client = altana(), signer = signerOf(p.wallet);
    setBusy("Sell to USDT and send it to the address you entered.");
    const calls = buildWithdrawCalls({
      guard: plan.guard, usdt: plan.usdt, to, amountRaw: BigInt(plan.transferUsdtRaw),
      sells: plan.sells.map((c) => ({ path: c.path, amountIn: BigInt(c.amountIn), minOut: BigInt(c.minOut), deadline: BigInt(c.deadline) })),
    });
    const tx = confirmed(await client.execute({ wallet: w, signer, calls }));
    setPlan(null); setAmount("");
    return `Sent ${usd(Number(plan.transferUsdtRaw) / 10 ** TOKENS.USDT.decimals)} USDT. Transaction ${tx}.`;
  });

  // Pause, revoke the session, clear the guard's approvals (v1 tokens on a v1 wallet) unless the setup batch that
  // follows clears them (Move), mark the portfolio revoked.
  const revokeAccess = async (clearApprovals = true) => {
    if (!p.guard) throw new Error("Guard address unknown");
    // Pause first: the agent stops at once even if a wallet step below is cancelled.
    await must(api("/api/portfolio", { status: "paused" }, "PATCH"));
    const client = altana(), signer = signerOf(p.wallet);
    if (p.sessionPublicKey) {
      setBusy("Revoke the agent's session key.");
      await client.revokeSession({ wallet: w, signer, session: p.sessionPublicKey });
    }
    if (clearApprovals) {
      setBusy("Remove the guard's permission to move your tokens.");
      const tokens = p.legacy ? V1_TOKENS : GUARD_TOKENS.map((a) => TOKENS[a].address);
      confirmed(await client.execute({ wallet: w, signer, calls: buildStopCalls({ guard: p.guard, tokens }) }));
    }
    await must(api("/api/portfolio", { status: "revoked" }, "PATCH"));
  };
  const stop = () => run(async () => {
    await revokeAccess();
    setConfirmStop(false);
    return "Agent stopped and access revoked. Your funds stay in your wallet.";
  });
  // v1 → current guard: stop on v1, then the normal setup (pick a mix, approve, grant) on the current guard.
  const move = () => run(async () => {
    const blocked = moveBlocker(p.celoRaw);
    if (blocked) throw new Error(blocked);
    await revokeAccess(false); // the new setup's single owner batch also clears the v1 approvals
    router.push("/plan");
  });

  const copy = async () => { await navigator.clipboard.writeText(p.wallet.address); setCopied(true); };
  const title = { manage: "manage", withdraw: "withdraw", access: "controls" }[p.part];

  return (
    <div className="card">
      <div className="bar"><span><b>&gt;_</b> {title}</span><span className="micro">{p.part === "manage" ? "you decide" : "signed with your passkey"}</span></div>
      {error && <p className="error" role="alert" style={{ margin: 14 }}>{error}</p>}
      {done && <p className="pad" role="status" style={{ color: "var(--spot)" }}>{done}</p>}

      {p.part === "manage" && <>
        <div className="pad stack tight">
          <span className="micro">Add funds</span>
          <p className="addr" style={{ fontSize: 13 }}>{p.wallet.address}</p>
          <button className="btn ghost compact" type="button" onClick={copy}><span>{copied ? "Copied" : "Copy address"}</span><span aria-hidden="true">⧉</span></button>
          <p className="muted" style={{ fontSize: 12 }}>Send USDT on the Celo network. The agent spreads it over your mix.</p>
        </div>
        <div className="pad stack tight" style={{ borderTop: "1px solid var(--line)" }}>
          <label className="micro" htmlFor="preset">Change mix</label>
          <select id="preset" className="field" value={preset} onChange={(e) => setPreset(e.target.value)}>
            {(Object.keys(PRESETS) as PresetId[]).map((id) => <option key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</option>)}
          </select>
          <p className="muted" style={{ fontSize: 12 }}>{mixText(preset as PresetId)}</p>
          {preset !== p.preset && <p className="muted" style={{ fontSize: 12 }}>The agent moves to the new mix step by step, within your daily limit. Each rebalance pays a small network fee.</p>}
          <button className="btn ghost compact" type="button" disabled={preset === p.preset || !!busy} onClick={changePreset}><span>Save new mix</span><span aria-hidden="true">→</span></button>
        </div>
      </>}

      {p.part === "withdraw" && p.legacy && (
        <div className="pad stack tight">
          <span className="micro">Move to the new mix</span>
          <p className="muted" style={{ fontSize: 12 }}>The mixes now hold USDT, gold, BTC and ETH, through a new guard contract. Moving revokes the agent on the old guard (one passkey confirmation), then you pick a mix and grant access again in two confirmations; the second one also clears the old guard&apos;s approvals. Granting pays Altana&apos;s registration fee of about 8.5 CELO, and setup needs 19 CELO in your wallet first. Your funds stay in your wallet throughout.</p>
          <button className="btn compact" type="button" disabled={!!busy} onClick={move}><span>Move to the new mix</span><span aria-hidden="true">→</span></button>
        </div>
      )}

      {p.part === "withdraw" && !p.legacy && (
        <div className="pad stack tight">
          <p className="muted" style={{ fontSize: 12 }}>Sells what is needed for USDT and sends it to an address you choose, in one passkey confirmation.</p>
          <label className="micro" htmlFor="amt">Amount in USD</label>
          <input id="amt" className="field" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => { setAmount(e.target.value); setPlan(null); }} />
          <label className="micro" htmlFor="to">Recipient address (Celo network)</label>
          <input id="to" className="field" type="text" placeholder="0x…" autoComplete="off" spellCheck={false} value={to} onChange={(e) => { setTo(e.target.value.trim()); setPlan(null); }} />
          {to && !toValid && <span style={{ color: "var(--danger)", fontSize: 12 }}>Enter 0x followed by 40 hex characters (checksum must match if mixed case).</span>}
          {!plan ? (
            <button className="btn ghost compact" type="button" disabled={!toValid || !(Number(amount) > 0) || !!busy} onClick={review}><span>Review</span><span aria-hidden="true">→</span></button>
          ) : (
            <>
              <div className="card">
                <div className="row"><span className="micro">Sells first</span><span>{plan.sells.length} swap{plan.sells.length === 1 ? "" : "s"} via the guard</span></div>
                <div className="row"><span className="micro">You send</span><b>{usd(Number(plan.transferUsdtRaw) / 10 ** TOKENS.USDT.decimals)} USDT</b></div>
                <div className="row"><span className="micro">To</span><span style={{ overflowWrap: "anywhere" }}>{to}</span></div>
              </div>
              <p className="error">Double-check the address. Onchain transfers can&apos;t be undone.</p>
              <button className="btn compact" type="button" disabled={!!busy} onClick={withdraw}><span>Confirm withdrawal</span><span aria-hidden="true">→</span></button>
            </>
          )}
        </div>
      )}

      {p.part === "access" && <>
        {!p.legacy && <div className="pad stack tight">
          <span className="micro">Renew access</span>
          <p className="muted" style={{ fontSize: 12 }}>Starts a new 30-day session with a daily limit sized to your current portfolio. Increases apply after 24 h. Renewal pays Altana&apos;s registration fee again: about 8.5 CELO (≈ $0.50), and your wallet must hold about 9.5 CELO first.</p>
          <button className="btn ghost compact" type="button" disabled={!p.sessionActive || !!busy} onClick={() => renew("Access renewed for 30 days. Limit increases take effect after 24 hours.")}><span>Renew access</span><span aria-hidden="true">→</span></button>
        </div>}
        <div className="pad stack tight" style={{ borderTop: "1px solid var(--line)" }}>
          {p.sessionActive && !confirmStop && <button className="btn danger compact" type="button" onClick={() => setConfirmStop(true)}><span>Stop agent &amp; revoke access</span><span aria-hidden="true">■</span></button>}
          {confirmStop && (
            <>
              <p style={{ fontSize: 12 }}>The agent stops now, its session key is revoked and the guard loses its token approvals. Your funds stay where they are.</p>
              <div className="inline">
                <button className="btn danger compact" type="button" disabled={!!busy} onClick={stop} style={{ width: "auto" }}><span>Yes, stop it</span></button>
                <button className="lnk" type="button" onClick={() => setConfirmStop(false)}>Cancel</button>
              </div>
            </>
          )}
          {p.sessionActive && p.status === "paused" && <button className="btn compact" type="button" disabled={!!busy} onClick={resume}><span>Resume agent</span><span aria-hidden="true">→</span></button>}
          {!p.sessionActive && !p.legacy && (
            <>
              <p style={{ fontSize: 12 }}>The agent has no valid permission on your wallet (stopped, expired or revoked), so it is not trading. Granting again pays Altana&apos;s registration fee of about 8.5 CELO; deposit about 9.5 CELO first.</p>
              <button className="btn compact" type="button" disabled={!!busy} onClick={() => renew("Access granted again. The agent resumes on its next check.")}><span>Grant access again</span><span aria-hidden="true">→</span></button>
            </>
          )}
        </div>
      </>}
      <PasskeySheet text={busy} />
    </div>
  );
}
