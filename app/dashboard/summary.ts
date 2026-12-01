import { formatUnits } from "viem";
import { ASSETS, RULES, TOKENS, type AssetId } from "@/lib/config";

export type Trade = { id: string; txHash: string | null; asset: AssetId; side: "buy" | "sell"; usd: number; feeUsd: number | null; reason: string; status: "pending" | "ok" | "failed"; error: string | null; createdAt: string };
export type Notice = { id: string; body: string; createdAt: string };
export type Portfolio = {
  portfolio: { id: string; preset: string; status: "active" | "paused" | "revoked"; lastRebalanceAt: string | null };
  holdings: Partial<Record<AssetId, string>>;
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

const DAY_MS = 86_400_000;
/** A renewal pays one Altana registration (~8.5 CELO) and needs ~9.5 CELO in the wallet at send time. */
export const RENEW_CELO = 9.5;
export const CHECK_MINUTES = 15; // .github/workflows/tick.yml

export const presetName = (id: string) => id[0].toUpperCase() + id.slice(1);
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
export const isRunning = (d: Portfolio) => d.portfolio.status === "active" && d.session?.status === "active";
/** The guard counts its daily limit per UTC day. */
export const nextReset = (now: number) => clock(Math.floor(now / DAY_MS + 1) * DAY_MS);
export const maxDrift = (d: Portfolio) => Math.max(0, ...ASSETS.map(a => Math.abs((d.weights[a] ?? 0) - (d.targets[a] ?? 0))));

/** One plain sentence: what the agent is doing now and what happens next. */
export function statusLine(d: Portfolio, now: number): { tone: "ok" | "wait" | "stop"; text: string } {
  const mix = presetName(d.portfolio.preset);
  if (!isRunning(d) && d.portfolio.status !== "paused")
    return { tone: "stop", text: "Stopped. The agent has no access to your wallet and is not trading. Your funds stay in your wallet." };
  if (d.portfolio.status === "paused") return { tone: "wait", text: "Paused. The agent is not trading until you resume it." };
  if (d.trades.some(t => t.status === "pending")) return { tone: "ok", text: "Confirming a trade on Celo. This usually takes under a minute." };
  if (d.totalUsd < RULES.minPortfolioUsd)
    return { tone: "wait", text: `Waiting for funds. The agent trades once your portfolio is worth at least $${RULES.minPortfolioUsd}.` };
  if (maxDrift(d) <= RULES.driftBps)
    return { tone: "ok", text: `On target. The agent checks every ${CHECK_MINUTES} minutes and trades only when a holding is more than ${RULES.driftBps / 100}% off target.` };
  if (d.limits.limitsSet && (d.limits.remainingNotionalUsd < RULES.minTradeUsdFloor || d.limits.swapsLeft === 0))
    return { tone: "ok", text: `Today's trading limit is used. The agent continues toward your ${mix} mix after it resets at ${nextReset(now)}.` };
  const last = d.portfolio.lastRebalanceAt ? Date.parse(d.portfolio.lastRebalanceAt) : null;
  if (last !== null && now - last < RULES.cooldownSec * 1000)
    return { tone: "ok", text: `Rebalanced at ${clock(last)}. The agent waits 1 hour between rebalances, then continues toward your ${mix} mix.` };
  if (!d.trades.length) return { tone: "ok", text: `Starting. The agent buys your ${mix} mix on its next check, within ${CHECK_MINUTES} minutes.` };
  return { tone: "ok", text: `Off target. The agent rebalances on its next check, within ${CHECK_MINUTES} minutes.` };
}

/** Drift in basis points as plain words. */
export const driftText = (bps: number) => Math.abs(bps) < 50 ? "on target" : `${(Math.abs(bps) / 100).toFixed(1)}% ${bps > 0 ? "over" : "under"} target`;

export type TradeGroup = { id: string; txHash: string | null; createdAt: string; legs: Trade[]; feeUsd: number | null; status: Trade["status"]; initial: boolean; error: string | null };
/** The legs of one batch share a tx hash; the fee is stored on one leg only. */
export function groupTrades(trades: Trade[]): TradeGroup[] {
  const groups: TradeGroup[] = [];
  for (const t of trades) {
    const g = t.txHash ? groups.find(x => x.txHash === t.txHash) : undefined;
    if (!g) { groups.push({ id: t.id, txHash: t.txHash, createdAt: t.createdAt, legs: [t], feeUsd: t.feeUsd, status: t.status, initial: t.reason === "initial", error: t.error }); continue; }
    g.legs.push(t);
    if (t.feeUsd != null) g.feeUsd = (g.feeUsd ?? 0) + t.feeUsd;
    if (t.status !== "ok") g.status = t.status;
    g.error ??= t.error;
  }
  return groups;
}

export const daysLeft = (expiresAt: string | null, now: number) => expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / DAY_MS)) : 0;

/** Warns in the last week of a session, with the CELO a renewal needs. */
export function accessNotice(d: Portfolio, now: number): string | null {
  if (!isRunning(d)) return null;
  const n = daysLeft(d.session!.expiresAt, now);
  if (n > 7) return null;
  const celo = Number(formatUnits(BigInt(d.holdings.CELO ?? "0"), TOKENS.CELO.decimals));
  const short = celo < RENEW_CELO ? ` Deposit about ${(RENEW_CELO - celo).toFixed(1)} CELO first.` : "";
  return `Agent access ends in ${n} day${n === 1 ? "" : "s"}. Renew it under Access: renewal costs about 8.5 CELO in fees, so keep about ${RENEW_CELO} CELO in your wallet (you have ${celo.toFixed(1)} CELO).${short}`;
}
