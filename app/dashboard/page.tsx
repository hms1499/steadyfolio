"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useWallet } from "@/lib/altana/browser";
import { setupDestination } from "@/lib/altana/browser-setup";
import { formatUnits } from "viem";
import { ASSETS, TOKENS } from "@/lib/config";
import { portfolioFloorUsd } from "@/lib/rebalance/plan";
import { bandBps } from "@/lib/rebalance/weights";
import { ASSET_COLOR, ASSET_LABEL, short, usd } from "../_components/data";
import { TokenIcon } from "../_components/token-icon";
import { TopBar, errorText } from "../_components/shell";
import { feeText } from "@/lib/notify/messages";
import { OwnerActions } from "./actions";
import { fromCeloFees } from "@/lib/rebalance/fees";
import { accessNotice, activityFeed, allowanceText, checkStatus, legText, TICKER, BAND_TEXT, checkedText, daysLeft, groupTrades, holdingChip, isRunning, nextCheck, presetName, resetText, when, statusLine, whyText, type Portfolio } from "./summary";
import { FORWARD } from "../_components/page-transition";

const TABS = [["home", "Home"], ["activity", "Activity"], ["money", "Money"], ["agent", "Agent"]] as const;
type Tab = (typeof TABS)[number][0];
const TRADE_STATUS = { ok: ["ok", "DONE"], pending: ["", "CONFIRMING"], failed: ["warn", "FAILED"] } as const;
const DAY_MS = 86_400_000;

// 10.5 Dashboard. Phone: one section per bottom tab. Desktop: left = what is happening (status, mix, activity),
// right = what the owner can do, in rising risk (money, agent access, stop).
export default function Dashboard() {
  const router = useRouter();
  const wallet = useWallet();
  const [data, setData] = useState<Portfolio | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [now, setNow] = useState(0); // read when data arrives: render must not read the clock
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [tab, setTab] = useState<Tab>("home");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch("/api/portfolio", { cache: "no-store" }).catch(() => null);
      if (!alive) return;
      if (!r) return setError({ status: 0, text: "Network error. Retrying." });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setData(j); setNow(Date.now()); setError(null); } else setError({ status: r.status, text: j.error ?? `HTTP ${r.status}` });
    };
    // Hidden tabs skip the 30 s poll and catch up as soon as they are shown again.
    const fresh = () => { if (!document.hidden) load(); };
    load();
    const t = setInterval(fresh, 30_000);
    document.addEventListener("visibilitychange", fresh);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", fresh); };
  }, [nonce]);

  const show = (t: Tab) => { setTab(t); requestAnimationFrame(() => document.getElementById(t)?.scrollIntoView({ block: "start" })); };
  const running = data ? isRunning(data) : false;
  const stopped = data?.portfolio.status === "revoked";
  const check = data && checkStatus(data, now);
  const status = !data ? null : running && check?.late ? ["warn", "CHECK LATE"] : running ? ["ok", "RUNNING"] : stopped ? ["", "STOPPED"] : data.portfolio.status === "paused" ? ["", "PAUSED"] : ["warn", "NO ACCESS"];
  const line = data && statusLine(data, now);
  const notice = data && accessNotice(data, now);
  const allowance = data && allowanceText(data.limits);
  const granted = data?.approvals?.filter((a) => a.raw !== "0") ?? [];
  const groups = data ? groupTrades(data.trades) : [];
  const expires = data?.session?.expiresAt ?? null;
  const renewDue = !!data && running && (daysLeft(expires, now) <= 7 || data.needsLimitUpdate);
  const renewOpens = expires ? when(new Date(Date.parse(expires) - 7 * DAY_MS).toISOString()) : null;
  const celoKept = data ? Number(formatUnits(BigInt(data.holdings.CELO ?? "0"), TOKENS.CELO.decimals)) : 0;
  const needs = fromCeloFees(data?.celoFees); // null: the fee read failed, all CELO counts as kept
  const reserve = needs ? Number(formatUnits(needs.keepWei, TOKENS.CELO.decimals)) : celoKept;
  const belowFloor = !!data && !stopped && data.totalUsd < portfolioFloorUsd(data.portfolio.lastRebalanceAt !== null);
  const upcoming = data && !belowFloor ? nextCheck(data, now) : null;
  // Signed in as one wallet while this browser signs with another: never mix one wallet's data with the other's passkey.
  const other = !!data && !!wallet && data.wallet !== wallet.address.toLowerCase();
  const openCurrent = async () => {
    if (!wallet) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      const to = await setupDestination(wallet.address);
      if (to === "/dashboard") { setData(null); setNonce((n) => n + 1); } else router.push(to, { transitionTypes: FORWARD });
    } catch (e) { setSwitchError(errorText(e)); }
    finally { setSwitching(false); }
  };
  const sec = (t: Tab) => `sec stack${tab === t ? " on" : ""}`;
  const actions = (part: "status" | "mix" | "money" | "agent") => wallet && data && (
    <OwnerActions part={part} wallet={wallet} guard={data.guard} preset={data.portfolio.preset} status={data.portfolio.status}
      sessionActive={data.session?.status === "active"} sessionPublicKey={data.session?.publicKey ?? null} reload={() => setNonce((n) => n + 1)}
      legacy={data.legacy} holdings={data.holdings} prices={data.prices} minTradeUsd={data.minTradeUsd} dailyLimitUsd={data.limits.dailyNotionalUsd} totalUsd={data.totalUsd} renewDue={renewDue} renewOpens={renewOpens} approvals={data.approvals} now={now} celoFees={data.celoFees} />
  );

  return (
    <>
      <TopBar right={wallet && <Link href="/wallets" className="chip" style={{ color: "var(--fg)", fontSize: 11 }} transitionTypes={FORWARD} aria-label={`Wallet ${short(wallet.address)}: switch wallet`}>{short(wallet.address)}<span className="wide-only"> · Switch</span></Link>} />
      <main className="page wide stack dash-page">
        {error && (error.status === 401 || error.status === 404 ? (
          <div className="card pad stack tight">
            <p>{error.status === 401 ? "This browser is not signed in to a Steadyfolio portfolio." : "No portfolio for this wallet yet."}</p>
            <Link href="/start" className="lnk" transitionTypes={FORWARD}>Start or continue setup</Link>
          </div>
        ) : <p className="error" role="alert">{error.text}</p>)}
        {!data && !error && <div className="card"><div className="loader" /><p className="pad muted">Reading your portfolio…</p></div>}
        {other && wallet && (
          <div className="card pad stack tight">
            <p>This page is signed in to {short(data.wallet)}, but the wallet selected on this browser is {short(wallet.address)}.</p>
            <button className="btn" type="button" disabled={switching} onClick={openCurrent}><span>Open {short(wallet.address)}</span><span aria-hidden="true">→</span></button>
            {switchError && <p className="error" role="alert">{switchError}</p>}
            <Link href="/wallets" className="lnk" transitionTypes={FORWARD}>See all wallets</Link>
          </div>
        )}
        {data && !other && line && status && (
          <div className="dash">
            <h1 className="sr">Your Steadyfolio portfolio</h1>
            <div className="stack">
              <section id="home" className={sec("home")} aria-label="Status and mix">
                <div className="card">
                  <div className="bar"><h2 className="sr">Status</h2><span className={`chip ${status[0]}`}>{status[1]}</span><span className="micro">{stopped ? "" : running ? check?.text : checkedText(data.portfolio.lastCheckedAt, now)}</span></div>
                  <div className="pad stack tight">
                    <p role="status" className="lead">{line.text}</p>
                    {belowFloor && <button className="lnk" type="button" onClick={() => show("money")}>Add funds</button>}
                    <span className="money">{usd(data.totalUsd)}</span>
                    <span className="muted fine">{presetName(data.portfolio.preset)} mix · {stopped ? `plus ${celoKept.toFixed(1)} CELO` : celoKept > reserve ? `plus ${reserve.toFixed(1)} CELO kept for fees; the other ${(celoKept - reserve).toFixed(1)} CELO is counted and sold into your mix` : `plus ${celoKept.toFixed(1)} CELO kept for fees, not counted`}</span>
                  </div>
                  {upcoming && (
                    <div className="row col" aria-label="Next check">
                      <span className="micro">{upcoming.when}</span>
                      {upcoming.orders.map((o) => (
                        <span key={o.asset + o.side} className="pv-line">
                          <span className="inline" style={{ gap: 6 }}><TokenIcon asset={o.asset} />{o.side === "buy" ? "Buy" : "Sell"} {ASSET_LABEL[o.asset]}</span>
                          <span className={o.waits ? "muted" : ""}>{o.waits ? `${usd(o.usd)} · waits` : `about ${usd(o.usd)}`}</span>
                        </span>
                      ))}
                      {upcoming.meter ? <>
                        <div className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (upcoming.meter.largest / upcoming.meter.min) * 100)}%`, background: "var(--spot)" }} /></div>
                        <span className="muted fine">Largest gap {usd(upcoming.meter.largest)} of the {usd(upcoming.meter.min)} a trade needs. Price moves or a deposit grow the gaps; smaller trades would lose too much to fees.</span>
                      </> : upcoming.orders.some((o) => o.waits) && <span className="muted fine">Gaps under {usd(data.minTradeUsd)} wait: fees would eat too much of them.</span>}
                      <span className="muted fine">Estimates at current prices; the daily limit and price checks can make trades smaller.</span>
                    </div>
                  )}
                  {data.session && !stopped ? <>
                    <div className="row start"><span style={{ color: "var(--spot)" }}>+</span>
                      <span>Swap-only access{data.limits.limitsSet ? ` · ${usd(data.limits.remainingNotionalUsd)} left today` : ""} · ends in {daysLeft(expires, now)} days
                        {data.guard && <> · <a className="lnk" href={`https://celoscan.io/address/${data.guard}#code`} target="_blank" rel="noreferrer">Verify guard ↗</a></>}</span></div>
                  </> : (
                    <div className="row"><div className="stack tight">
                      <p>Your funds are in your own wallet <span style={{ whiteSpace: "nowrap" }}>{wallet ? short(wallet.address) : ""}</span>. You can send any of them anywhere.</p>
                      <button className="lnk" type="button" onClick={() => show("money")}>Send funds</button></div></div>
                  )}
                  {check?.late && <div className="row start note"><span>{check.late}</span></div>}
                  {notice && <div className="row start note"><span>{notice}</span></div>}
                  {data.needsLimitUpdate && running && <div className="row start note"><span>Your portfolio grew more than 50% since you granted access, so the daily limit now slows rebalancing. Renew access to resize it; increases start after 24 h.</span></div>}
                  {actions("status")}
                </div>

                <div className="card">
                  <div className="bar"><h2><b>&gt;_</b> {stopped ? "holdings" : "your mix"}</h2><span className="micro">{stopped ? "share of value" : "now / target · allowed range"}</span></div>
                  {ASSETS.map((a, i) => {
                    const w = data.weights[a] ?? 0, t = data.targets[a] ?? 0, chip = holdingChip(a, w, t, data.totalUsd, running && !belowFloor, data.next);
                    return (
                      <div key={a} className="pad stack tight" style={{ borderTop: i ? "1px solid var(--line)" : 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <span className="inline"><TokenIcon asset={a} /><b style={{ fontWeight: 600 }}>{ASSET_LABEL[a]}{TICKER[a] ? ` · ${TICKER[a]}` : ""}</b></span>
                          <span>{usd((data.totalUsd * w) / 10000)}</span>
                        </div>
                        <div className="meter" aria-hidden="true">
                          <i style={{ width: `${w / 100}%`, background: ASSET_COLOR[a] }} />
                          {!stopped && <><s style={{ left: `${(t - bandBps(t)) / 100}%`, width: `${(2 * bandBps(t)) / 100}%` }} /><b style={{ left: `calc(${t / 100}% - 1px)` }} /></>}
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between" }} className="muted fine">
                          <span>{(w / 100).toFixed(1)}%{stopped ? " of value" : ` · target ${t / 100}%`}</span>
                          {!stopped && <span className={`chip plain ${chip.next ? "ok" : ""}`}>{chip.text}</span>}
                        </div>
                      </div>
                    );
                  })}
                  {!stopped && <div className="row"><span className="muted fine">The marks around each target show its allowed range: the agent trades only when a holding leaves it ({BAND_TEXT}). It sells CELO above the 10 it keeps for fees and never buys CELO.</span></div>}
                  <div className="row"><span className="micro">Last trade</span><span>{when(data.portfolio.lastRebalanceAt)}</span></div>
                  {actions("mix")}
                </div>
                <p className="muted fine">No promised returns. XAUt0 tracks the world gold price, not physical or local gold. WBTC and WETH are bridged tokens that track the price of bitcoin and ether.</p>
              </section>

              <section id="activity" className={sec("activity")} aria-label="Activity">
                <div className="card">
                  <div className="bar"><h2><b>&gt;_</b> activity</h2><span className="micro">{groups.length} {groups.length === 1 ? "rebalance" : "rebalances"}{data.feesUsd > 0 ? ` · fees ${feeText(data.feesUsd)}` : ""}</span></div>
                  {groups.length === 0 && <p className="pad muted">No trades yet. The agent checks every 15 minutes; the first trade buys your target mix.</p>}
                  {/* shortcut: trade notices repeat the trade rows (they carry the tx link); add a kind column if more notice types appear */}
                  {activityFeed(data.notifications.filter((n) => !n.body.includes("celoscan.io/tx/")), groups).map((f) => f.kind === "notice" ? (
                    <div key={f.id} className="row col">
                      <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(f.createdAt)}</span><span className="chip">NOTICE</span></span>
                      <span style={{ whiteSpace: "pre-line" }}>{f.notice.body}</span>
                    </div>
                  ) : ((g) => (
                    <div key={g.id} className="row col">
                      <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(g.createdAt)}</span><span className={`chip ${TRADE_STATUS[g.status][0]}`}>{TRADE_STATUS[g.status][1]}</span></span>
                      <span style={{ fontWeight: 600 }}>{g.status === "failed" ? "Rebalance failed" : g.initial ? "First allocation" : "Rebalanced"}</span>
                      {g.legs.map((t) => <span key={t.id} className="inline" style={{ flexWrap: "nowrap", alignItems: "baseline" }}><TokenIcon asset={t.asset} /><span>{legText(t)}</span></span>)}
                      <span className="muted fine">
                        {g.status === "failed" ? `Nothing was traded${g.error ? ` (${g.error})` : ""}.` : whyText(g)}
                        {g.feeUsd != null ? ` Network fee ${feeText(g.feeUsd)}.` : ""}
                      </span>
                      {g.txHash && <a className="lnk" href={`https://celoscan.io/tx/${g.txHash}`} target="_blank" rel="noreferrer">View on Celoscan ↗</a>}
                    </div>
                  ))(f.group))}
                  {groups.length > 0 && <p className="pad muted fine">Network fees are paid in USDT from your wallet. Each access grant also paid Altana&apos;s $0.50 registration fee in CELO, not included here.</p>}
                </div>
              </section>
            </div>

            <div className="stack">
              <section id="money" className={sec("money")} aria-label="Money">{actions("money")}</section>

              <section id="agent" className={sec("agent")} aria-label="Agent access">
                <div className="card">
                  <div className="bar"><h2><b>&gt;_</b> agent access</h2><span className="micro">{running ? "active" : stopped ? "revoked" : data.session ? "paused" : "none"}</span></div>
                  {stopped ? <div className="row"><span>Access revoked. The agent can&apos;t act in your wallet.{data.approvals?.every((a) => a.raw === "0") ? " Guard permissions removed on all tokens ✓" : ""}</span></div> : <>
                  <div className="row start"><span style={{ color: "var(--spot)" }}>+</span><span>Swaps between USDT, gold, BTC and ETH inside your wallet, only through the guard contract, and sells CELO above the 10 it keeps.</span></div>
                  <div className="row start"><span style={{ color: "var(--danger)" }}>×</span><span>Can&apos;t send funds out of your wallet, call other contracts or raise its own limits.</span></div>
                  {data.approvals === null ? <div className="row"><span className="muted fine">Couldn&apos;t read token permissions right now.</span></div> : granted.length > 0 && (
                    <div className="pad stack tight" style={{ borderTop: "1px solid var(--line)" }}>
                      <span className="fine">The guard can move these tokens, only through capped swaps:</span>
                      {granted.map((a) => (
                        <span key={a.asset} style={{ display: "flex", justifyContent: "space-between" }}><span className="inline"><TokenIcon asset={a.asset} />{ASSET_LABEL[a.asset]}</span><span className="muted">{a.unlimited ? "unlimited" : formatUnits(BigInt(a.raw), TOKENS[a.asset].decimals)}</span></span>
                      ))}
                      {data.guard && <span className="muted fine">Spender: <a className="lnk" href={`https://celoscan.io/address/${data.guard}#code`} target="_blank" rel="noreferrer">guard {short(data.guard)} ↗</a></span>}
                    </div>
                  )}
                  </>}
                  {!stopped && <>
                  {allowance && data.session && (
                    <div className="pad stack tight" style={{ borderTop: "1px solid var(--line)" }}>
                      <span style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><span className="micro">Trade allowance today</span><span>{allowance.text}</span></span>
                      <div className="meter" aria-hidden="true"><i style={{ width: `${allowance.usedShare * 100}%`, background: "var(--spot)" }} /></div>
                      <span className="muted fine">Resets {resetText(now)}</span>
                    </div>
                  )}
                  <div className="row"><span className="micro">Access ends</span><span>{expires ? `${when(expires)} · in ${daysLeft(expires, now)} days` : "no access"}</span></div>
                  <div className="row"><span className="muted fine">The agent runs on this site and only with this key: if the site is down, it can&apos;t trade either.</span></div>
                  {running && expires && (
                    <div className="row"><span className="muted fine">The agent stops when access ends.</span>
                      <a className="lnk" href={`/api/renewal-reminder?until=${encodeURIComponent(expires)}`}>Add renewal reminder</a></div>
                  )}
                  </>}
                  <details className="tech">
                    <summary className="micro">Technical details</summary>
                    <div className="row"><span className="micro">Session key</span><span>{data.session ? short(data.session.address) : "none"}</span></div>
                    <div className="row"><span className="micro">Can call</span><span>RebalanceGuard.rebalanceSwap</span></div>
                    {data.guard && <div className="row"><span className="micro">Guard</span><a className="lnk" href={`https://celoscan.io/address/${data.guard}#code`} target="_blank" rel="noreferrer">{short(data.guard)} ↗</a></div>}
                    <div className="row"><span className="micro">ERC-8021 tag</span><span>{process.env.NEXT_PUBLIC_ATTRIBUTION_CODE}</span></div>
                  </details>
                </div>
                {actions("agent")}
              </section>
            </div>
          </div>
        )}
      </main>
      {data && (
        <nav className="tabs" aria-label="Dashboard sections">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => { setTab(id); window.scrollTo(0, 0); }}>{label}</button>
          ))}
        </nav>
      )}
    </>
  );
}
