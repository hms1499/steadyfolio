"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatUnits, getAddress, isAddress } from "viem";
import { altana, SIGNED_TEXT, signerOf, type StoredWallet } from "@/lib/altana/browser";
import { buildSendCalls, buildStopCalls, buildWithdrawCalls } from "@/lib/altana/client";
import { onboard } from "@/lib/altana/onboard";
import { ASSETS, GUARD_TOKENS, PRESETS, TOKENS, V1_TOKENS, type AssetId, type PresetId } from "@/lib/config";
import { ASSET_LABEL, usd } from "../_components/data";
import { TokenIcon } from "../_components/token-icon";
import { PasskeySheet, errorText } from "../_components/shell";
import { floorCents, fmtToken, moveBlocker, parseAmount, reviewExpired, TICKER, waitingLine } from "./summary";
import { stopSteps } from "./stop";
import { exclusive } from "./exclusive";
import { MixPreview } from "./mix-preview";
import type { Prices } from "@/lib/rebalance/weights";
import { pathAsset } from "@/lib/chain/path";
import type { Approval } from "@/lib/chain/reads";
import type { Waiting } from "@/lib/rebalance/plan";
import { FORWARD } from "../_components/page-transition";
import { celoText, fromCeloFees, type CeloFees } from "@/lib/rebalance/fees";

type Hex = `0x${string}`;
type WithdrawPlan = { guard: Hex; usdt: Hex; transferUsdtRaw: string; sells: { path: Hex; amountIn: string; minOut: string; deadline: string }[] };
type WithdrawMax = { maxUsd: number; totalUsd: number; waiting: Waiting[] };

const api = async (url: string, body: unknown, method = "POST") => {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("Couldn't reach Steadyfolio, so nothing changed. Check your connection and try again.");
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const must = async (p: ReturnType<typeof api>) => {
  const r = await p;
  if (r.status !== 200) throw new Error(String(r.json.error ?? `HTTP ${r.status}`));
  return r.json;
};
const SEND_ASSETS: AssetId[] = [...ASSETS, "CELO"];
const validAddress = (a: string) => isAddress(a, { strict: false }) && (() => { try { getAddress(a); return true; } catch { return false; } })();

const mixText = (id: PresetId) => ASSETS.map((a) => `${(PRESETS[id][a] ?? 0) / 100}% ${ASSET_LABEL[a]}`).join(" · ");

// 10.6 Owner actions, by dashboard section. Every on-chain step is the owner's own passkey-signed, pre-tagged batch.
export function OwnerActions(p: {
  part: "status" | "mix" | "money" | "agent"; wallet: StoredWallet; guard: Hex | null; preset: string; status: "active" | "paused" | "revoked";
  sessionActive: boolean; sessionPublicKey: Hex | null; reload: () => void; legacy: boolean; holdings: Partial<Record<AssetId, string>>;
  prices: Prices; minTradeUsd: number; dailyLimitUsd: number;
  totalUsd: number; renewDue: boolean; renewOpens: string | null; approvals: Approval[] | null; now: number; celoFees: CeloFees | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ text: string; tx?: Hex } | null>(null); // tx: shown as a Celoscan link, a raw hash overflows the card
  const [preset, setPreset] = useState(p.preset);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<WithdrawPlan | null>(null);
  const [limit, setLimit] = useState<WithdrawMax | "loading" | null>(null); // null: not read yet, or the read failed
  const [useMax, setUseMax] = useState(false);
  const sendBox = useRef<HTMLDetailsElement>(null);
  const sendSelect = useRef<HTMLSelectElement>(null);
  const [sendAsset, setSendAsset] = useState<AssetId>("USDT");
  const [sendAmount, setSendAmount] = useState("");
  const [sendTo, setSendTo] = useState("");
  const [sendReview, setSendReview] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [copied, setCopied] = useState(false);

  const stopped = p.status === "revoked";
  const w = { address: p.wallet.address };
  const celoRaw = BigInt(p.holdings.CELO ?? "0");
  // Live Altana fee amounts; without them, the $0.50 USD wording (the fee is $0.50 per registration, paid in CELO).
  const needs = fromCeloFees(p.celoFees);
  const feeTxt = needs ? `about ${celoText(needs.feeWei)} CELO` : "$0.50, paid in CELO";
  const renewTxt = needs ? `about ${celoText(needs.renewWei)} CELO` : "enough CELO for Altana's $0.50 fee";
  const setupTxt = needs ? `about ${celoText(needs.setupWei)} CELO` : "enough CELO for two $0.50 registrations";
  const run = (fn: () => Promise<string | { text: string; tx?: Hex } | void>) => exclusive(async () => {
    setError(null); setDone(null); setPending(true);
    // Reload after a failure too: steps before a cancelled prompt (Stop's revoke) may already have changed the portfolio.
    try { const msg = await fn(); if (msg) setDone(typeof msg === "string" ? { text: msg } : msg); } catch (e) { setError(errorText(e)); } finally { setBusy(null); setPending(false); p.reload(); }
  });
  const locked = !!busy || pending; // this card's action is running; other cards are held off by exclusive()
  const confirmed = (r: { status: string; transactionHash?: Hex }) => {
    if (r.status !== "CONFIRMED") throw new Error(`Transaction ${r.status.toLowerCase()}${r.transactionHash ? ` (${r.transactionHash})` : ""}`);
    return r.transactionHash;
  };

  const changePreset = () => run(async () => {
    await must(api("/api/portfolio", { preset }, "PATCH"));
    return "Mix changed. The agent moves toward it on its next checks.";
  });
  // Same flow renews limits, or grants a fresh session after expiry/invalidation (activate without preset).
  const renew = (msg: string) => run(async () => {
    const client = altana(), signer = signerOf(p.wallet, () => setBusy(SIGNED_TEXT));
    await onboard({
      wallet: p.wallet.address, api, step: setBusy,
      execute: (calls) => client.execute({ wallet: w, signer, calls }),
      grant: (g) => client.grantSession({ wallet: w, signer, ...g }),
    });
    if (p.status !== "active") await must(api("/api/portfolio", { status: "active" }, "PATCH"));
    return msg;
  });
  const setStatus = (status: "active" | "paused", msg: string) => run(async () => {
    try { await must(api("/api/portfolio", { status }, "PATCH")); } catch (e) {
      throw new Error(`${errorText(e)} The agent was not ${status === "paused" ? "paused: it keeps trading" : "resumed"}.`);
    }
    return msg;
  });

  // Today's maximum: read when the withdraw form opens and after a withdrawal. A failed read leaves the form as before.
  const loadMax = async () => {
    setLimit("loading");
    try {
      const r = await fetch("/api/withdraw-plan");
      setLimit(r.ok ? await r.json() : null);
    } catch { setLimit(null); }
  };
  const max = typeof limit === "object" ? limit : null;
  const maxShown = max ? floorCents(max.maxUsd) : 0;
  const overMax = !!max && !useMax && Number(amount) > max.maxUsd;
  const fillMax = () => { setAmount(String(maxShown)); setUseMax(true); setPlan(null); };
  const sendAs = (a: AssetId) => {
    setSendAsset(a); setSendAmount(""); setSendReview(false);
    if (sendBox.current) sendBox.current.open = true;
    sendSelect.current?.focus();
  };
  const review = () => run(async () => {
    setPlan(null);
    const r = await api("/api/withdraw-plan", useMax ? { max: true } : { usd: Number(amount) });
    if (r.status === 409 && r.json.error === "over_max") {
      setLimit({ maxUsd: r.json.maxUsd, totalUsd: max?.totalUsd ?? p.totalUsd, waiting: r.json.waiting });
      return `Prices moved since you opened this. You can now withdraw up to ${usd(floorCents(r.json.maxUsd))}.`;
    }
    if (r.status !== 200) throw new Error(String(r.json.error ?? `HTTP ${r.status}`));
    setPlan(r.json as WithdrawPlan);
  });
  const withdraw = () => run(async () => {
    if (!plan) return;
    if (reviewExpired(plan.sells.map((c) => c.deadline), Date.now())) {
      setPlan(null); // no passkey prompt for a batch the guard would reject
      throw new Error("This review is out of date. Review again for current prices.");
    }
    const client = altana(), signer = signerOf(p.wallet, () => setBusy(SIGNED_TEXT));
    setBusy("Sell to USDT and send it to the address you entered.");
    const calls = buildWithdrawCalls({
      guard: plan.guard, usdt: plan.usdt, to, amountRaw: BigInt(plan.transferUsdtRaw),
      sells: plan.sells.map((c) => ({ path: c.path, amountIn: BigInt(c.amountIn), minOut: BigInt(c.minOut), deadline: BigInt(c.deadline) })),
    });
    const tx = confirmed(await client.execute({ wallet: w, signer, calls }));
    setPlan(null); setAmount(""); setUseMax(false);
    void loadMax();
    return { text: `Sent ${usd(Number(plan.transferUsdtRaw) / 10 ** TOKENS.USDT.decimals)} USDT.`, tx };
  });

  const balance = (a: AssetId) => BigInt(p.holdings[a] ?? "0");
  const sendDecimals = TOKENS[sendAsset].decimals;
  const sendRaw = parseAmount(sendAmount, sendDecimals) ?? 0n;
  const tooPrecise = (sendAmount.split(".")[1] ?? "").length > sendDecimals;
  const sendShown = formatUnits(sendRaw, sendDecimals); // the amount actually sent, as Review and the result show it
  const sendOk = validAddress(sendTo) && sendRaw > 0n && sendRaw <= balance(sendAsset);
  const send = () => run(async () => {
    const client = altana(), signer = signerOf(p.wallet, () => setBusy(SIGNED_TEXT));
    setBusy(`Send ${sendShown} ${ASSET_LABEL[sendAsset]} to the address you entered.`);
    const tx = confirmed(await client.execute({ wallet: w, signer, calls: buildSendCalls({ token: TOKENS[sendAsset].address, to: sendTo, amountRaw: sendRaw }) }));
    setSendReview(false); setSendAmount("");
    return { text: `Sent ${sendShown} ${ASSET_LABEL[sendAsset]}.`, tx };
  });

  // Pause, revoke the session, mark the portfolio revoked, then clear the guard's approvals (v1 tokens on a v1 wallet)
  // unless the setup batch that follows clears them (Move).
  const revokeAccess = async (clearApprovals = true) => {
    const guard = p.guard;
    if (!guard) throw new Error("Guard address unknown");
    const client = altana(), signer = signerOf(p.wallet, () => setBusy(SIGNED_TEXT));
    const session = p.sessionPublicKey;
    await stopSteps({
      pause: async () => { await must(api("/api/portfolio", { status: "paused" }, "PATCH")); },
      revokeSession: session ? async () => {
        setBusy("Revoke the agent's session key.");
        await client.revokeSession({ wallet: w, signer, session });
      } : undefined,
      markRevoked: async () => { await must(api("/api/portfolio", { status: "revoked" }, "PATCH")); },
      clearApprovals: clearApprovals ? async () => {
        setBusy("Remove the guard's permission to move your tokens.");
        const tokens = p.legacy ? V1_TOKENS : GUARD_TOKENS.map((a) => TOKENS[a].address);
        confirmed(await client.execute({ wallet: w, signer, calls: buildStopCalls({ guard, tokens }) }));
      } : undefined,
    });
  };
  const stop = () => run(async () => {
    await revokeAccess();
    setConfirmStop(false);
    return "Agent stopped and access revoked. Your funds stay in your wallet.";
  });
  // v1 → current guard: stop on v1, then the normal setup (pick a mix, approve, grant) on the current guard.
  // After Stop, clears whatever the guard may still move (for example when the owner cancelled Stop's second prompt).
  const leftovers = stopped ? (p.approvals ?? []).filter((a) => a.raw !== "0").map((a) => a.asset) : [];
  const clearApprovals = () => run(async () => {
    if (!p.guard) throw new Error("Guard address unknown");
    const client = altana(), signer = signerOf(p.wallet, () => setBusy(SIGNED_TEXT));
    setBusy("Remove the guard's permission to move your tokens.");
    confirmed(await client.execute({ wallet: w, signer, calls: buildStopCalls({ guard: p.guard, tokens: leftovers.map((a) => TOKENS[a].address) }) }));
    return "Guard permissions removed.";
  });
  const move = () => run(async () => {
    const blocked = moveBlocker(celoRaw, needs);
    if (blocked) throw new Error(blocked);
    await revokeAccess(false); // the new setup's single owner batch also clears the v1 approvals
    router.push("/plan", { transitionTypes: FORWARD });
  });

  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(p.wallet.address)).then(
    () => { setCopied(true); setTimeout(() => setCopied(false), 2000); },
    () => setError("Couldn't copy. Select the address above and copy it by hand."),
  );
  const feedback = <>
    {error && <p className="error" role="alert">{error}</p>}
    {done && <p style={{ color: "var(--spot)" }}>{done.text}{done.tx && <> <a className="lnk" href={`https://celoscan.io/tx/${done.tx}`} target="_blank" rel="noreferrer">View on Celoscan ↗</a></>}</p>}
  </>;
  // Always mounted, so screen readers announce the message when it changes (an inserted live region is often missed).
  const announce = <p className="sr" role="status">{done?.text ?? ""}</p>;
  const go = (label: string, onClick: () => void, kind = "") => (
    <button className={`btn compact ${kind}`} type="button" disabled={locked} onClick={onClick}><span>{label}</span><span aria-hidden="true">→</span></button>
  );

  // The one next step for this portfolio's state, shown under the status sentence.
  if (p.part === "status") return (
    <div className="pad stack tight" style={{ borderTop: "1px solid var(--line)" }}>
      {announce}{feedback}
      {stopped ? <>
        {leftovers.length > 0 && <>
          <p className="note fine" style={{ padding: "8px 10px" }}>The guard can still move {leftovers.map((a) => ASSET_LABEL[a]).join(", ")}. Nobody can use this without a new grant, but you can remove it now (one passkey confirmation).</p>
          {go("Remove permissions", clearApprovals)}
        </>}
        <p className="fine">Start again picks a mix and grants new access. Setup needs {setupTxt} in your wallet first, for Altana&apos;s $0.50 registration fees paid in CELO.</p>
        <Link className="btn compact" href="/plan" transitionTypes={FORWARD}><span>Start again</span><span aria-hidden="true">→</span></Link>
      </> : p.legacy ? <>
        <p className="fine">The mixes now hold USDT, gold, BTC and ETH, through a new guard contract. Moving revokes the agent on the old guard (one passkey confirmation), then you pick a mix and grant access again in two confirmations; the second one also clears the old guard&apos;s approvals. Setup needs {setupTxt} in your wallet first, for Altana&apos;s $0.50 registration fees paid in CELO. Your funds stay in your wallet throughout.</p>
        {go("Move to the new mix", move)}
      </> : !p.sessionActive ? <>
        <p className="fine">The agent&apos;s access ended (expired or revoked), so it is not trading. Granting again pays Altana&apos;s registration fee ({feeTxt}); keep {renewTxt} in your wallet first.</p>
        {go("Grant access again", () => renew("Access granted again. The agent resumes on its next check."))}
      </> : p.status === "paused" ? <>
        {go("Resume agent", () => setStatus("active", "Agent resumed. It trades again from its next check."))}
      </> : <>
        {p.renewDue && go("Renew access", () => renew("Access renewed for 30 days. Limit increases take effect after 24 hours."))}
        {go("Pause agent", () => setStatus("paused", "Agent paused. It makes no trades until you resume it."), "ghost")}
        <p className="muted fine">Pausing is instant and needs no passkey. Access and funds stay as they are.</p>
      </>}
      <PasskeySheet text={busy} />
    </div>
  );

  if (p.part === "mix") return stopped || p.legacy ? null : (
    <>{announce}<details className="tech">
      <summary className="micro">Change mix</summary>
      <div className="pad stack tight">
        {feedback}
        <label className="micro" htmlFor="preset">Mix</label>
        <select id="preset" className="field" value={preset} onChange={(e) => setPreset(e.target.value)}>
          {(Object.keys(PRESETS) as PresetId[]).map((id) => <option key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</option>)}
        </select>
        <p className="muted fine">{mixText(preset as PresetId)}</p>
        {preset !== p.preset && <MixPreview preset={preset as PresetId} holdings={p.holdings} prices={p.prices} minTradeUsd={p.minTradeUsd} capUsd={p.dailyLimitUsd} keepWei={needs?.keepWei ?? null} />}
        <button className="btn ghost compact" type="button" disabled={preset === p.preset || locked} onClick={changePreset}><span>Save new mix</span><span aria-hidden="true">→</span></button>
      </div>
    </details></>
  );

  if (p.part === "money") return (
    <div className="card">
      <div className="bar"><h2><b>&gt;_</b> money</h2><span className="micro">sends need your passkey</span></div>
      {announce}
      {(error || done) && <div className="pad stack tight">{feedback}</div>}
      <div className="pad stack tight">
        <span className="micro">Add funds</span>
        <p className="addr" style={{ fontSize: 13 }}>{p.wallet.address}</p>
        <button className="btn ghost compact" type="button" onClick={copy}><span>{copied ? "Copied" : "Copy address"}</span><span aria-hidden="true">⧉</span></button>
        <p className="muted fine">{stopped ? "Send tokens on the Celo network only. The agent is stopped, so nothing is traded." : "Send USDT on the Celo network only; tokens sent from another network can be lost. The agent spreads it over your mix."}</p>
      </div>

      {!stopped && !p.legacy && (
        <details className="tech" onToggle={(e) => { if (e.currentTarget.open) void loadMax(); }}>
          <summary className="micro">Withdraw as USDT</summary>
          <div className="pad stack tight">
          <p className="muted fine">Sells what is needed for USDT and sends it to an address you choose, in one passkey confirmation. The agent keeps balancing what is left.</p>
          {limit === "loading" && <div className="stack tight"><div className="loader" /><span className="muted fine">Checking what you can withdraw today…</span></div>}
          {max && (max.maxUsd > 0 ? (
            <div className="inline" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
              <b>You can withdraw up to {usd(maxShown)} today</b>
              <button className="btn ghost compact" type="button" style={{ width: "auto" }} disabled={locked} onClick={fillMax}><span>Max</span></button>
            </div>
          ) : <b>Nothing can be withdrawn as USDT right now</b>)}
          {max && max.maxUsd < max.totalUsd && max.waiting.map((x, i) => (
            <p key={i} className="muted fine">
              {x.asset && <><TokenIcon asset={x.asset} />{" "}</>}{waitingLine(x, p.now)}
              {x.reason === "price_gap" && x.asset && <> <button className="lnk" type="button" onClick={() => sendAs(x.asset!)}>Send {TICKER[x.asset] ?? ASSET_LABEL[x.asset]} as it is</button></>}
            </p>
          ))}
          {max && max.maxUsd === 0 && <button className="lnk" type="button" onClick={() => sendAs(sendAsset)}>Send a token as it is</button>}
          {max && max.maxUsd > 0 && <p className="muted fine">Up to 1% of what is sold is kept back as price protection and stays in your wallet as USDT.</p>}
          {!(max && max.maxUsd === 0) && <>
          <label className="micro" htmlFor="amt">{max ? "Amount in USD" : `Amount in USD (up to about ${usd(p.totalUsd)})`}</label>
          <input id="amt" className="field" type="number" inputMode="decimal" min="0" step="any" aria-invalid={overMax} aria-describedby={overMax ? "amt-err" : undefined} value={amount} onChange={(e) => { setAmount(e.target.value); setUseMax(false); setPlan(null); }} />
          {overMax && <>
            <span id="amt-err" className="fine" style={{ color: "var(--danger)" }}>More than you can withdraw today.</span>
            <button className="lnk" type="button" onClick={fillMax}>Withdraw {usd(maxShown)} instead</button>
          </>}
          <label className="micro" htmlFor="to">Recipient address (Celo network)</label>
          <input id="to" className="field" type="text" placeholder="0x…" autoComplete="off" spellCheck={false} aria-invalid={!!to && !validAddress(to)} aria-describedby={to && !validAddress(to) ? "to-err" : undefined} value={to} onChange={(e) => { setTo(e.target.value.trim()); setPlan(null); }} />
          {to && !validAddress(to) && <span id="to-err" className="fine" style={{ color: "var(--danger)" }}>Enter 0x followed by 40 hex characters (checksum must match if mixed case).</span>}
          {!plan ? (
            <button className="btn ghost compact" type="button" disabled={!validAddress(to) || !(Number(amount) > 0) || overMax || locked} onClick={review}><span>Review</span><span aria-hidden="true">→</span></button>
          ) : (
            <>
              <div className="card">
                {plan.sells.map((c, i) => {
                  const a = pathAsset(c.path);
                  return <div key={i} className="row"><span className="micro">Sell</span><span className="inline" style={{ flexWrap: "nowrap" }}>{a && <TokenIcon asset={a} />}<span>{a ? `${fmtToken(c.amountIn, a)} ${ASSET_LABEL[a]}` : "via the guard"} · at least {fmtToken(c.minOut, "USDT")} USDT</span></span></div>;
                })}
                <div className="row"><span className="micro">You send</span><b>{usd(Number(plan.transferUsdtRaw) / 10 ** TOKENS.USDT.decimals)} USDT</b></div>
                <div className="row"><span className="micro">To</span><span style={{ overflowWrap: "anywhere" }}>{to}</span></div>
              </div>
              <p className="error">Double-check the address. Onchain transfers can&apos;t be undone.</p>
              {go("Confirm withdrawal", withdraw)}
            </>
          )}
          </>}
          </div>
        </details>
      )}

      <details ref={sendBox} className="tech" open={stopped || p.legacy}>
        <summary className="micro">{stopped || p.legacy ? "Send a token" : "Send a token as it is"}</summary>
        <div className="pad stack tight">
          <p className="muted fine">Sends one token straight from your wallet, without selling. Works even after the agent is stopped.</p>
          <label className="micro" htmlFor="send-asset">Token</label>
          <div className="inline" style={{ flexWrap: "nowrap" }}>
          <TokenIcon asset={sendAsset} size={20} />
          <select ref={sendSelect} id="send-asset" className="field" value={sendAsset} onChange={(e) => { setSendAsset(e.target.value as AssetId); setSendAmount(""); setSendReview(false); }}>
            {SEND_ASSETS.map((a) => <option key={a} value={a}>{ASSET_LABEL[a]} · {formatUnits(balance(a), TOKENS[a].decimals)} in wallet</option>)}
          </select>
          </div>
          <label className="micro" htmlFor="send-amt">Amount in {ASSET_LABEL[sendAsset]}</label>
          <div className="inline" style={{ flexWrap: "nowrap" }}>
            <input id="send-amt" className="field" type="number" inputMode="decimal" min="0" step="any" aria-invalid={sendRaw > balance(sendAsset) || tooPrecise} aria-describedby={sendRaw > balance(sendAsset) || tooPrecise ? "send-amt-err" : undefined} value={sendAmount} onChange={(e) => { setSendAmount(e.target.value); setSendReview(false); }} />
            <button className="btn ghost compact" type="button" style={{ width: "auto" }} onClick={() => { setSendAmount(formatUnits(balance(sendAsset), TOKENS[sendAsset].decimals)); setSendReview(false); }}><span>Max</span></button>
          </div>
          {sendRaw > balance(sendAsset) && <span id="send-amt-err" className="fine" style={{ color: "var(--danger)" }}>That is more than your wallet holds.</span>}
          {tooPrecise && <span id="send-amt-err" className="fine" style={{ color: "var(--danger)" }}>{ASSET_LABEL[sendAsset]} allows at most {sendDecimals} decimals.</span>}
          {!stopped && sendAsset === "CELO" && <span className="muted fine">Keep {renewTxt} if you want to renew the agent&apos;s access later.</span>}
          <label className="micro" htmlFor="send-to">Recipient address (Celo network)</label>
          <input id="send-to" className="field" type="text" placeholder="0x…" autoComplete="off" spellCheck={false} aria-invalid={!!sendTo && !validAddress(sendTo)} aria-describedby={sendTo && !validAddress(sendTo) ? "send-to-err" : undefined} value={sendTo} onChange={(e) => { setSendTo(e.target.value.trim()); setSendReview(false); }} />
          {sendTo && !validAddress(sendTo) && <span id="send-to-err" className="fine" style={{ color: "var(--danger)" }}>Enter 0x followed by 40 hex characters (checksum must match if mixed case).</span>}
          {!sendReview ? (
            <button className="btn ghost compact" type="button" disabled={!sendOk || locked} onClick={() => setSendReview(true)}><span>Review</span><span aria-hidden="true">→</span></button>
          ) : (
            <>
              <div className="card">
                <div className="row"><span className="micro">You send</span><b>{sendShown} {ASSET_LABEL[sendAsset]}</b></div>
                <div className="row"><span className="micro">To</span><span style={{ overflowWrap: "anywhere" }}>{sendTo}</span></div>
              </div>
              <p className="error">Double-check the address and that it accepts {ASSET_LABEL[sendAsset]} on Celo. Onchain transfers can&apos;t be undone.</p>
              {go("Confirm send", send)}
            </>
          )}
        </div>
      </details>
      <PasskeySheet text={busy} />
    </div>
  );

  // part === "agent": renewal, then the stop control last, with its reassurance before the button.
  // After Stop only its result stays here (the reload marks the portfolio revoked before the owner reads it).
  if (stopped) return <>{announce}{(error || done) && <div className="stack tight">{feedback}</div>}</>;
  return (
    <>
      {announce}
      {(error || done) && <div className="stack tight">{feedback}</div>}
      {!p.legacy && p.sessionActive && (
        <div className="card pad stack tight">
          <h2 className="micro">Renew access</h2>
          {p.renewDue ? <>
            <p className="muted fine">Starts a new 30-day session with a daily limit sized to your current portfolio. It pays Altana&apos;s registration fee again ({feeTxt}) and needs {renewTxt} in your wallet first.</p>
            {/* phones only: on desktop the status card's Renew sits beside this card */}
            {go("Renew access", () => renew("Access renewed for 30 days. Limit increases take effect after 24 hours."), "ghost phone-only")}
          </> : <p className="muted fine">Renewal opens {p.renewOpens ?? "7 days before access ends"}. It costs {feeTxt}, so keep {renewTxt} in your wallet.</p>}
        </div>
      )}
      {/* Also without a session (expired, invalid): Stop is then the only free way to clear the guard's approvals. */}
      <div className="card pad stack tight" style={{ borderColor: "var(--danger)" }}>
        <h2 className="micro" style={{ color: "var(--danger)" }}>Stop for good</h2>
        <p className="fine">Stopping revokes the agent&apos;s key and the guard&apos;s permission to move your tokens. Your funds stay in your wallet; this page keeps showing them and you can still send them anywhere. Starting again later pays Altana&apos;s $0.50 registration fees in CELO.</p>
        {p.status === "active" && p.sessionActive && !confirmStop && go("Pause instead", () => setStatus("paused", "Agent paused. It makes no trades until you resume it."), "ghost")}
        {!confirmStop ? (
          <button className="btn danger compact" type="button" disabled={locked} onClick={() => setConfirmStop(true)}><span>Stop agent &amp; revoke access</span><span aria-hidden="true">■</span></button>
        ) : (
          <div className="inline">
            <button className="btn danger compact" type="button" disabled={locked} onClick={stop} style={{ width: "auto" }}><span>Yes, stop it</span></button>
            <button className="lnk" type="button" onClick={() => setConfirmStop(false)}>Cancel</button>
          </div>
        )}
      </div>
      <PasskeySheet text={busy} />
    </>
  );
}
