"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@/lib/altana/browser";
import { ASSETS, RULES, type AssetId } from "@/lib/config";
import { ASSET_COLOR, ASSET_LABEL, short, usd } from "../_components/data";
import { TopBar } from "../_components/shell";
import { OwnerActions } from "./actions";

type Trade = { id: string; txHash: string | null; asset: AssetId; side: "buy" | "sell"; usd: number; feeUsd: number | null; reason: string; status: "pending" | "ok" | "failed"; error: string | null; createdAt: string };
type Notice = { id: string; body: string; createdAt: string };
type Portfolio = {
  portfolio: { id: string; preset: string; status: "active" | "paused" | "revoked"; lastRebalanceAt: string | null };
  totalUsd: number;
  weights: Partial<Record<AssetId, number>>;
  targets: Partial<Record<AssetId, number>>;
  trades: Trade[];
  notifications: Notice[];
  session: { address: string; publicKey: `0x${string}` | null; status: string; expiresAt: string | null } | null;
  limits: { remainingNotionalUsd: number; swapsLeft: number; limitsSet: boolean };
  needsLimitUpdate: boolean;
  guard: `0x${string}` | null;
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "never");
const pts = (bps: number) => `${bps >= 0 ? "+" : ""}${(bps / 100).toFixed(1)}`;

// 10.5 Dashboard
export default function Dashboard() {
  const wallet = useWallet();
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch("/api/portfolio", { cache: "no-store" }).catch(() => null);
      if (!alive) return;
      if (!r) return setError({ status: 0, text: "Network error. Retrying." });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setData(j); setError(null); } else setError({ status: r.status, text: j.error ?? `HTTP ${r.status}` });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [nonce]);

  const running = data?.portfolio.status === "active" && data.session?.status === "active";
  const status = !data ? null : running ? ["ok", "RUNNING"] : data.portfolio.status === "paused" ? ["", "PAUSED"] : ["warn", "STOPPED"];
  const drifts = data ? ASSETS.map((a) => (data.weights[a] ?? 0) - (data.targets[a] ?? 0)) : [];
  const maxDrift = Math.max(0, ...drifts.map(Math.abs));

  return (
    <>
      <TopBar right={<>
        <span className="chip">Celo mainnet</span>
        {wallet && <span className="chip" style={{ color: "var(--fg)" }}>{short(wallet.address)}</span>}
        {status && <span className={`chip ${status[0]}`}>{status[1]}</span>}
      </>} />
      <main className="page wide stack">
        {error && (error.status === 401 || error.status === 404 ? (
          <div className="card pad stack tight">
            <p>{error.status === 401 ? "This browser is not signed in to a Steadyfolio portfolio." : "No active portfolio for this wallet."}</p>
            <Link href="/start" className="lnk">Start or continue setup</Link>
          </div>
        ) : <p className="error" role="alert">{error.text}</p>)}
        {!data && !error && <div className="card"><div className="loader" /><p className="pad muted">Reading your portfolio…</p></div>}
        {data && (
          <div className="dash">
            <div className="stack">
              <div className="card">
                <div className="bar"><span><b>&gt;_</b> agent.status</span>{status && <span className={`chip ${status[0]}`}>{status[1]}</span>}</div>
                <div className="pad stack tight">
                  <span className="micro">Total value</span>
                  <span className="px" style={{ fontSize: 40, lineHeight: 1.1 }}>{usd(data.totalUsd)}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{data.portfolio.preset[0].toUpperCase() + data.portfolio.preset.slice(1)} · excludes the 1 CELO fee reserve</span>
                  {data.totalUsd < RULES.minPortfolioUsd && <span className="chip warn">Below {RULES.minPortfolioUsd} USD: the agent waits until you deposit more</span>}
                </div>
              </div>
              {data.needsLimitUpdate && (
                <div className="banner">
                  <p className="micro" style={{ color: "#fff" }}>Update limits</p>
                  <p style={{ marginTop: 6 }}>Your portfolio grew more than 50% since you granted access, so the daily limits now cap rebalancing. Updating them takes a new 30-day session; increases start after 24 h.</p>
                </div>
              )}
              <div className="card">
                <div className="bar"><span className="micro">Allocation</span><span className="micro">current / target</span></div>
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
                        <span>{(w / 100).toFixed(1)}% · target {t / 100}%</span>
                        <span className={`chip ${Math.abs(w - t) > RULES.driftBps ? "warn" : ""}`}>drift {pts(w - t)}</span>
                      </div>
                    </div>
                  );
                })}
                <div className="row"><span className="micro">Max drift</span><span>{(maxDrift / 100).toFixed(1)} pts · rebalances above {RULES.driftBps / 100}</span></div>
                <div className="row"><span className="micro">Last rebalance</span><span>{when(data.portfolio.lastRebalanceAt)}</span></div>
              </div>
              <p className="micro">No promised returns · XAUt0 tracks the world gold price, not physical or local gold</p>
            </div>
            <div className="stack">
              <div className="card">
                <div className="bar"><span><b>&gt;_</b> activity.log</span><span className="micro">{data.trades.length} trades</span></div>
                {data.trades.length === 0 && <p className="pad muted">No trades yet. The agent checks every 15 minutes; the first one buys your target mix.</p>}
                {/* shortcut: trade notices repeat the trade rows (they carry the tx link); add a kind column if more notice types appear */}
                {data.notifications.filter((n) => !n.body.includes("celoscan.io/tx/")).map((n) => (
                  <div key={n.id} className="row" style={{ flexDirection: "column", gap: 3 }}>
                    <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(n.createdAt)}</span><span className="chip">NOTICE</span></span>
                    <span style={{ whiteSpace: "pre-line" }}>{n.body}</span>
                  </div>
                ))}
                {data.trades.map((t) => (
                  <div key={t.id} className="row" style={{ flexDirection: "column", gap: 3 }}>
                    <span style={{ display: "flex", justifyContent: "space-between" }}><span className="micro">{when(t.createdAt)}</span><span className={`chip ${t.status === "ok" ? "ok" : t.status === "failed" ? "warn" : ""}`}>{t.status.toUpperCase()}</span></span>
                    <span style={{ fontWeight: 600 }}>{t.side === "sell" ? "Sold" : "Bought"} {usd(t.usd)} {ASSET_LABEL[t.asset] ?? t.asset}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{t.reason === "initial" ? "Initial allocation." : "Drifted from target."}{t.feeUsd != null ? ` Fee ${usd(t.feeUsd)}.` : ""}{t.status === "failed" && t.error ? ` ${t.error}` : ""}</span>
                    {t.txHash && <a href={`https://celoscan.io/tx/${t.txHash}`} target="_blank" rel="noreferrer" style={{ fontSize: 11 }}>tx {short(t.txHash)} ↗</a>}
                  </div>
                ))}
              </div>
              <div className="card">
                <div className="bar"><span><b>&gt;_</b> session.key</span><span className="micro">{data.session?.status ?? "none"}</span></div>
                <div className="row"><span className="micro">Can call</span><span>RebalanceGuard.rebalanceSwap</span></div>
                <div className="row"><span className="micro">Left today</span><span>{data.limits.limitsSet ? `${usd(data.limits.remainingNotionalUsd)} · ${data.limits.swapsLeft} swaps` : "limits not set"}</span></div>
                <div className="row"><span className="micro">Expires</span><span>{when(data.session?.expiresAt ?? null)}</span></div>
                <div className="row"><span className="micro">ERC-8021 tag</span><span>{process.env.NEXT_PUBLIC_ATTRIBUTION_CODE}</span></div>
              </div>
              {wallet && (
                <OwnerActions wallet={wallet} guard={data.guard} preset={data.portfolio.preset} status={data.portfolio.status}
                  sessionActive={data.session?.status === "active"} sessionPublicKey={data.session?.publicKey ?? null} reload={() => setNonce((n) => n + 1)} />
              )}
            </div>
          </div>
        )}
      </main>
    </>
  );
}
