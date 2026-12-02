"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@/lib/altana/browser";
import { ASSETS } from "@/lib/config";
import { bandBps } from "@/lib/rebalance/weights";
import { ASSET_COLOR, ASSET_LABEL, short, usd } from "../_components/data";
import { TopBar } from "../_components/shell";
import { OwnerActions } from "./actions";
import { accessNotice, BAND_TEXT, daysLeft, driftText, groupTrades, isRunning, nextReset, presetName, statusLine, type Portfolio } from "./summary";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "never");
const TABS = [["overview", "Overview"], ["activity", "Activity"], ["withdraw", "Withdraw"], ["access", "Access"]] as const;
type Tab = (typeof TABS)[number][0];
const TRADE_STATUS = { ok: ["ok", "DONE"], pending: ["", "CONFIRMING"], failed: ["warn", "FAILED"] } as const;

// 10.5 Dashboard. Phone: one section per bottom tab. Desktop: every section, in two columns.
export default function Dashboard() {
  const wallet = useWallet();
  const [data, setData] = useState<Portfolio | null>(null);
  const [now, setNow] = useState(0); // read when data arrives: render must not read the clock
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [tab, setTab] = useState<Tab>("overview");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch("/api/portfolio", { cache: "no-store" }).catch(() => null);
      if (!alive) return;
      if (!r) return setError({ status: 0, text: "Network error. Retrying." });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setData(j); setNow(Date.now()); setError(null); } else setError({ status: r.status, text: j.error ?? `HTTP ${r.status}` });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [nonce]);

  const running = data ? isRunning(data) : false;
  const status = !data ? null : running ? ["ok", "RUNNING"] : data.portfolio.status === "paused" ? ["", "PAUSED"] : ["warn", "STOPPED"];
  const line = data && statusLine(data, now);
  const notice = data && accessNotice(data, now);
  const groups = data ? groupTrades(data.trades) : [];
  const sec = (t: Tab) => `sec stack${tab === t ? " on" : ""}`;
  const actions = (part: "manage" | "withdraw" | "access") => wallet && data && (
    <OwnerActions part={part} wallet={wallet} guard={data.guard} preset={data.portfolio.preset} status={data.portfolio.status}
      sessionActive={data.session?.status === "active"} sessionPublicKey={data.session?.publicKey ?? null} reload={() => setNonce((n) => n + 1)}
      legacy={data.legacy} celoRaw={BigInt(data.holdings.CELO ?? "0")} />
  );

  return (
    <>
      <TopBar right={<>
        <span className="chip">Celo mainnet</span>
        {wallet && <span className="chip" style={{ color: "var(--fg)" }}>{short(wallet.address)}</span>}
        {status && <span className={`chip ${status[0]}`}>{status[1]}</span>}
      </>} />
      <main className="page wide stack dash-page">
        {error && (error.status === 401 || error.status === 404 ? (
          <div className="card pad stack tight">
            <p>{error.status === 401 ? "This browser is not signed in to a Steadyfolio portfolio." : "No active portfolio for this wallet."}</p>
            <Link href="/start" className="lnk">Start or continue setup</Link>
          </div>
        ) : <p className="error" role="alert">{error.text}</p>)}
        {!data && !error && <div className="card"><div className="loader" /><p className="pad muted">Reading your portfolio…</p></div>}
        {data && line && (
          <div className="dash">
            <section className={sec("overview")} aria-label="Overview">
              <div className="card">
                <div className="bar"><span><b>&gt;_</b> overview</span>{status && <span className={`chip ${status[0]}`}>{status[1]}</span>}</div>
                <div className="pad stack tight">
                  <p role="status" style={{ fontSize: 14, color: line.tone === "stop" ? "var(--danger)" : "var(--fg)" }}>{line.text}</p>
                  <span className="micro" style={{ marginTop: 8 }}>Total value</span>
                  <span className="px" style={{ fontSize: 40, lineHeight: 1.1 }}>{usd(data.totalUsd)}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{presetName(data.portfolio.preset)} mix · excludes the 10 CELO kept for fees</span>
                </div>
              </div>
              {notice && <div className="banner"><p className="micro" style={{ color: "#fff" }}>Renew access</p><p style={{ marginTop: 6 }}>{notice}</p></div>}
              {data.needsLimitUpdate && (
                <div className="banner">
                  <p className="micro" style={{ color: "#fff" }}>Daily limit too small</p>
                  <p style={{ marginTop: 6 }}>Your portfolio grew more than 50% since you granted access, so the daily limit now slows rebalancing. Renew access under Access to resize it; increases start after 24 h.</p>
                </div>
              )}
              <div className="card">
                <div className="bar"><span className="micro">Your mix</span><span className="micro">now / target</span></div>
                {ASSETS.map((a, i) => {
                  const w = data.weights[a] ?? 0, t = data.targets[a] ?? 0;
                  return (
                    <div key={a} className="pad stack tight" style={{ borderTop: i ? "1px solid var(--line)" : 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span className="inline"><span className="swatch" style={{ background: ASSET_COLOR[a] }} aria-hidden="true" /><b style={{ fontWeight: 600 }}>{ASSET_LABEL[a]}{a === "XAUT0" ? " · XAUt0" : ""}</b></span>
                        <span>{usd((data.totalUsd * w) / 10000)}</span>
                      </div>
                      <div className="meter" aria-hidden="true"><i style={{ width: `${w / 100}%`, background: ASSET_COLOR[a] }} /><b style={{ left: `calc(${t / 100}% - 1px)` }} /></div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }} className="muted">
                        <span>{(w / 100).toFixed(1)}% now · target {t / 100}%</span>
                        <span className={`chip ${!running && Math.abs(w - t) > bandBps(t) ? "warn" : ""}`}>{driftText(w - t)}</span>
                      </div>
                    </div>
                  );
                })}
                <div className="row"><span className="muted" style={{ fontSize: 12 }}>The agent rebalances when a holding drifts {BAND_TEXT}.</span></div>
                <div className="row"><span className="micro">Last rebalance</span><span>{when(data.portfolio.lastRebalanceAt)}</span></div>
              </div>
              <p className="micro">No promised returns · XAUt0 tracks the world gold price, not physical or local gold · WBTC and WETH are bridged tokens that track BTC and ETH</p>
              {actions("manage")}
            </section>

            <div className="stack">
              <section className={sec("activity")} aria-label="Activity">
                <div className="card">
                  <div className="bar"><span><b>&gt;_</b> activity</span><span className="micro">{groups.length} {groups.length === 1 ? "trade" : "trades"}</span></div>
                  {groups.length === 0 && <p className="pad muted">No trades yet. The agent checks every 15 minutes; the first trade buys your target mix.</p>}
                  {/* shortcut: trade notices repeat the trade rows (they carry the tx link); add a kind column if more notice types appear */}
                  {data.notifications.filter((n) => !n.body.includes("celoscan.io/tx/")).map((n) => (
                    <div key={n.id} className="row" style={{ flexDirection: "column", gap: 3 }}>
                      <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(n.createdAt)}</span><span className="chip">NOTICE</span></span>
                      <span style={{ whiteSpace: "pre-line" }}>{n.body}</span>
                    </div>
                  ))}
                  {groups.map((g) => (
                    <div key={g.id} className="row" style={{ flexDirection: "column", gap: 3 }}>
                      <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(g.createdAt)}</span><span className={`chip ${TRADE_STATUS[g.status][0]}`}>{TRADE_STATUS[g.status][1]}</span></span>
                      <span style={{ fontWeight: 600 }}>{g.status === "failed" ? "Rebalance failed" : g.initial ? "First allocation" : "Rebalanced"}</span>
                      {g.legs.map((t) => <span key={t.id}>{t.side === "sell" ? "Sold" : "Bought"} {usd(t.usd)} of {ASSET_LABEL[t.asset] ?? t.asset}</span>)}
                      <span className="muted" style={{ fontSize: 12 }}>
                        {g.initial ? "Bought your target mix." : `A holding drifted ${BAND_TEXT}.`}
                        {g.feeUsd != null ? ` Network fee ${usd(g.feeUsd)}.` : ""}{g.status === "failed" && g.error ? ` ${g.error}` : ""}
                      </span>
                      {g.txHash && <a href={`https://celoscan.io/tx/${g.txHash}`} target="_blank" rel="noreferrer" style={{ fontSize: 11 }}>View on Celoscan ↗</a>}
                    </div>
                  ))}
                </div>
              </section>

              <section className={sec("access")} aria-label="Access">
                <div className="card">
                  <div className="bar"><span><b>&gt;_</b> agent access</span><span className="micro">{running ? "active" : "none"}</span></div>
                  <div className="row start"><span style={{ color: "var(--spot)" }}>+</span><span>Swaps between USDT, gold, BTC and ETH inside your wallet, only through the guard contract.</span></div>
                  <div className="row start"><span style={{ color: "var(--danger)" }}>×</span><span>Can&apos;t send funds out of your wallet, call other contracts or raise its own limits.</span></div>
                  <div className="row"><span className="micro">Left today</span><span>{data.limits.limitsSet ? `${data.limits.swapsLeft ? usd(data.limits.remainingNotionalUsd) : "no swaps"} · resets ${nextReset(now)}` : "limits not set"}</span></div>
                  <div className="row"><span className="micro">Access ends</span><span>{data.session?.expiresAt ? `${when(data.session.expiresAt)} · in ${daysLeft(data.session.expiresAt, now)} days` : "no access"}</span></div>
                  {running && data.session?.expiresAt && (
                    <div className="row"><span className="muted" style={{ fontSize: 12 }}>The agent stops when access ends.</span>
                      <a href={`/api/renewal-reminder?until=${encodeURIComponent(data.session.expiresAt)}`} style={{ fontSize: 12 }}>Add renewal reminder to calendar</a></div>
                  )}
                  <details className="tech">
                    <summary className="micro">Technical details</summary>
                    <div className="row"><span className="micro">Session key</span><span>{data.session ? short(data.session.address) : "none"}</span></div>
                    <div className="row"><span className="micro">Can call</span><span>RebalanceGuard.rebalanceSwap</span></div>
                    {data.guard && <div className="row"><span className="micro">Guard</span><a href={`https://celoscan.io/address/${data.guard}`} target="_blank" rel="noreferrer">{short(data.guard)} ↗</a></div>}
                    <div className="row"><span className="micro">ERC-8021 tag</span><span>{process.env.NEXT_PUBLIC_ATTRIBUTION_CODE}</span></div>
                  </details>
                </div>
                {actions("access")}
              </section>

              <section className={sec("withdraw")} aria-label="Withdraw">{actions("withdraw")}</section>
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
