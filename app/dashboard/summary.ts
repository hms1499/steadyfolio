import { formatUnits, parseUnits } from "viem";
import { RULES, TOKENS, type AssetId } from "@/lib/config";
import { celoText, fromCeloFees, type CeloFees, type CeloNeeds } from "@/lib/rebalance/fees";
import { ASSET_LABEL, usd } from "../_components/data";
import { portfolioFloorUsd, type Plan, type Waiting } from "@/lib/rebalance/plan";
import { bandBps, type Prices } from "@/lib/rebalance/weights";
import type { Approval } from "@/lib/chain/reads";

export type Trade = { id: string; txHash: string | null; asset: AssetId; side: "buy" | "sell"; amountIn: string; amountOut: string | null; usd: number; feeUsd: number | null; reason: string; status: "pending" | "ok" | "failed"; error: string | null; createdAt: string };
export type Notice = { id: string; body: string; createdAt: string };
export type Portfolio = {
  wallet: string; // the signed-in wallet, lowercase
  portfolio: { id: string; preset: string; status: "active" | "paused" | "revoked"; lastRebalanceAt: string | null; lastCheckedAt: string | null };
  holdings: Partial<Record<AssetId, string>>;
  prices: Prices;
  totalUsd: number;
  weights: Partial<Record<AssetId, number>>;
  targets: Partial<Record<AssetId, number>>;
  trades: Trade[];
  notifications: Notice[];
  session: { address: string; publicKey: `0x${string}` | null; status: string; expiresAt: string | null } | null;
  limits: { remainingNotionalUsd: number; swapsLeft: number; limitsSet: boolean; dailyNotionalUsd: number; maxSwaps: number };
  needsLimitUpdate: boolean;
  /** What the agent's planner decides on its next check (from /api/portfolio). */
  next: Plan["reason"];
  minTradeUsd: number;
  /** Each holding's gap to its target before the minimum, the daily limit and sizing, largest first. */
  gaps: { asset: Exclude<AssetId, "USDT">; side: "buy" | "sell"; usd: number }[];
  /** Set up on guard v1 (no BTC/ETH): the agent no longer trades it until the owner moves to the current mix. */
  legacy: boolean;
  guard: `0x${string}` | null;
  /** The guard's ERC-20 allowances on this wallet; null when they couldn't be read. */
  approvals: Approval[] | null;
  /** Network fees of all confirmed trades, USD. */
  feesUsd: number;
  /** When the agent next looks at this portfolio (the tick's own due time). */
  nextCheckAt: string;
  /** Altana fee amounts from the live fee; null when it couldn't be read (all CELO counts as kept). */
  celoFees: CeloFees | null;
};

const DAY_MS = 86_400_000;
export const CHECK_MINUTES = 15; // .github/workflows/tick.yml

export const presetName = (id: string) => id[0].toUpperCase() + id.slice(1);
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
export const isRunning = (d: Portfolio) => d.portfolio.status === "active" && d.session?.status === "active";
/** The guard counts its daily limit per UTC day: time left to the next 00:00 UTC. */
export function resetText(now: number): string {
  const min = Math.ceil((Math.floor(now / DAY_MS + 1) * DAY_MS - now) / 60_000);
  const h = Math.floor(min / 60), m = min % 60;
  return `in ${[h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ")} (00:00 UTC)`;
}
/** A date and time in the viewer's zone, with its offset (e.g. "Dec 30, 09:16 PM GMT+7"). */
export function when(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso), o = { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" } as const;
  // Safari before 15.4 throws on "shortOffset"; a throw here would blank the whole dashboard.
  try { return d.toLocaleString("en-US", { ...o, timeZoneName: "shortOffset" }); } catch { return d.toLocaleString("en-US", o); }
}
/** The 5/25 drift band in words. */
export const BAND_TEXT = `more than ${RULES.driftBps / 100} points from target, or a quarter of a small target`;

/** One plain sentence: what the agent is doing now and what happens next. */
export function statusLine(d: Portfolio, now: number): { tone: "ok" | "wait" | "stop"; text: string } {
  const mix = presetName(d.portfolio.preset);
  if (d.portfolio.status === "revoked")
    return { tone: "stop", text: "Stopped. The agent has no access to your wallet and is not trading. Your funds stay in your wallet." };
  // Expired or invalid session on a live portfolio: the guard keeps its approvals until the owner stops it.
  if (d.session?.status !== "active" && !d.legacy)
    return { tone: "stop", text: "Access ended, so the agent is not trading. Grant access again to resume, or stop for good to remove the guard's permissions." };
  const pending = d.trades.some(t => t.status === "pending");
  if (d.legacy && !pending) return { tone: "wait", text: "A new mix with BTC and ETH is available. Move to it to keep the agent trading." };
  if (d.portfolio.status === "paused") {
    const ends = d.session?.expiresAt ? new Date(d.session.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
    return { tone: "wait", text: `Paused. The agent is not trading until you resume it.${ends ? ` Access still ends on ${ends}; pausing doesn't extend it.` : ""}` };
  }
  if (pending) return { tone: "ok", text: "Confirming a trade on Celo. This usually takes under a minute." };
  const floor = portfolioFloorUsd(d.portfolio.lastRebalanceAt !== null);
  if (d.totalUsd < floor)
    return { tone: "wait", text: `Waiting for funds. The agent trades once your portfolio is worth at least $${floor}.` };
  if (d.next === "in_band")
    return { tone: "ok", text: `On target. The agent checks every ${CHECK_MINUTES} minutes and trades only when a holding leaves its band.` };
  if (d.next === "no_notional_left" || (d.limits.limitsSet && (d.limits.remainingNotionalUsd < d.minTradeUsd || d.limits.swapsLeft === 0)))
    return { tone: "ok", text: `Today's trading limit is used. The agent continues toward your ${mix} mix after it resets ${resetText(now)}.` };
  const last = d.portfolio.lastRebalanceAt ? Date.parse(d.portfolio.lastRebalanceAt) : null;
  if (d.next === "cooldown" && last !== null)
    return { tone: "ok", text: `Rebalanced at ${clock(last)}. The agent waits 1 hour between rebalances, then continues toward your ${mix} mix.` };
  if (d.next === "orders_too_small")
    return { tone: "ok", text: `Close to target. Each trade would be under $${d.minTradeUsd.toFixed(2)}, so fees would eat too much of it. The agent trades once a gap grows or you add funds.` };
  if (!d.trades.length) return { tone: "ok", text: `Starting. The agent buys your ${mix} mix on its next check, within ${CHECK_MINUTES} minutes.` };
  return { tone: "ok", text: `Off target. The agent rebalances on its next check, within ${CHECK_MINUTES} minutes.` };
}

// Percentage points of the portfolio ("pts", not a percent of the target) and the dollars they are worth.
const gapText = (bps: number) => `${(Math.abs(bps) / 100).toFixed(1)} pts ${bps > 0 ? "over" : "under"}`;
const gapUsd = (bps: number, totalUsd: number) => usd((Math.abs(bps) / 10000) * totalUsd);

/** Drift in plain words: "within range" inside the agent's own 5/25 band, so it never contradicts "On target". */
export const driftText = (bps: number, targetBps: number, totalUsd: number) =>
  Math.abs(bps) <= bandBps(targetBps) ? "within range" : `${gapText(bps)} (${gapUsd(bps, totalUsd)})`;

/** A holding's chip: what the next check does to it, or its drift when the agent won't trade (all orders under the minimum). */
export function holdingChip(a: AssetId, w: number, t: number, totalUsd: number, acting: boolean, next: Portfolio["next"]): { text: string; next: boolean } {
  if (!acting || Math.abs(w - t) <= bandBps(t) || next === "orders_too_small") return { text: driftText(w - t, t, totalUsd), next: false };
  // USDT is never sold: buys spend it, sells refill it.
  const verb = a === "USDT" ? (w > t ? "spends" : "refills") : w > t ? "sells" : "buys";
  return { text: `${gapText(w - t)} (${gapUsd(w - t, totalUsd)}) · ${verb} next`, next: true };
}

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

/** Notices and rebalances in one list, newest first. */
export function activityFeed(notices: Notice[], groups: TradeGroup[]) {
  return [...notices.map((n) => ({ kind: "notice" as const, id: n.id, createdAt: n.createdAt, notice: n })),
    ...groups.map((g) => ({ kind: "trade" as const, id: g.id, createdAt: g.createdAt, group: g }))]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Why a rebalance traded: the holdings it sold were over target, the ones it bought under. */
// No target percentage: only today's targets are stored, and a mix change since would misstate an old trade.
export function whyText(g: TradeGroup): string {
  if (g.initial) return "Bought your target mix.";
  const sold = g.legs.filter(t => t.side === "sell" && t.asset !== "CELO"), bought = g.legs.filter(t => t.side === "buy");
  const gaps = [ // "was" only on the first clause
    ...sold.map(t => `${ASSET_LABEL[t.asset]} was over its target`),
    ...bought.map((t, i) => `${ASSET_LABEL[t.asset]} ${sold.length || i ? "" : "was "}under its target`),
  ];
  const celo = g.legs.some(t => t.side === "sell" && t.asset === "CELO") ? "Sold CELO above the amount kept for renewal fees." : "";
  return [gaps.length ? `${gaps.join(", ")}.` : "", celo].filter(Boolean).join(" ");
}

/** When the agent last looked at the portfolio (any tick, traded or not). */
export function checkedText(iso: string | null, now: number): string {
  if (!iso) return "Not checked yet";
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  return min < 1 ? "Checked just now" : min < 120 ? `Checked ${min} min ago` : `Checked ${Math.floor(min / 60)} h ago`;
}

/** Last and next check; `late` when a running portfolio is over 2 checks past its due time (not during cooldown or a pending trade). */
export function checkStatus(d: Portfolio, now: number): { text: string; late: string | null } {
  const due = Date.parse(d.nextCheckAt), step = CHECK_MINUTES * 60_000;
  const next = clock(Math.ceil(Math.max(due, now) / step) * step);
  const lateNow = isRunning(d) && !d.trades.some(t => t.status === "pending") && now > due + 2 * step;
  const since = clock(d.portfolio.lastCheckedAt ? Date.parse(d.portfolio.lastCheckedAt) : due);
  return {
    text: `${checkedText(d.portfolio.lastCheckedAt, now)} · next by ${next}`,
    late: lateNow ? `The agent hasn't checked your portfolio since ${since}. Your funds are safe in your wallet; it trades again when checks resume.` : null,
  };
}

export const daysLeft = (expiresAt: string | null, now: number) => expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / DAY_MS)) : 0;

/** Warns in the last week of a session, with the CELO a renewal needs. */
export function accessNotice(d: Portfolio, now: number): string | null {
  if (!isRunning(d)) return null;
  const n = daysLeft(d.session!.expiresAt, now);
  if (n > 7) return null;
  const raw = BigInt(d.holdings.CELO ?? "0");
  const have = `you have ${Number(formatUnits(raw, TOKENS.CELO.decimals)).toFixed(1)} CELO`;
  const ends = `Agent access ends in ${n} day${n === 1 ? "" : "s"}.`;
  const needs = fromCeloFees(d.celoFees);
  if (!needs) return `${ends} Renewing pays Altana's $0.50 registration fee in CELO (${have}).`;
  const short = raw < needs.renewWei ? ` Deposit about ${celoText(needs.renewWei - raw)} CELO first.` : "";
  return `${ends} Renewing costs about ${celoText(needs.feeWei)} CELO in fees, so keep about ${celoText(needs.renewWei)} CELO in your wallet (${have}).${short}`;
}

/** Why Move cannot start yet: it re-runs setup, whose deposit gate needs the live setup CELO, so check that before revoking v1. */
export function moveBlocker(celoRaw: bigint, needs: CeloNeeds | null): string | null {
  if (!needs) return "Couldn't read Altana's fee. Try again in a moment.";
  // 2% over /approve's gate: the fee may rise between this read and that one, and Move revokes v1 before it.
  const need = (needs.setupWei * 102n) / 100n;
  if (celoRaw >= need) return null;
  return `Moving runs the setup again, which needs about ${celoText(need)} CELO in your wallet (about ${celoText(needs.setupFeeWei)} CELO pays Altana's two registration fees; the rest stays). Deposit about ${celoText(need - celoRaw)} CELO first.`;
}

/** The guard's daily limit as used of total, with swaps left; null when the guard has no limits for this wallet. */
export function allowanceText(l: Portfolio["limits"]): { text: string; usedShare: number } | null {
  if (!l.limitsSet || l.dailyNotionalUsd <= 0) return null;
  const used = Math.max(0, l.dailyNotionalUsd - l.remainingNotionalUsd);
  return { text: `${usd(used)} of ${usd(l.dailyNotionalUsd)} used · ${l.swapsLeft} of ${l.maxSwaps} swaps left`, usedShare: used / l.dailyNotionalUsd };
}

export const TICKER: Partial<Record<AssetId, string>> = { XAUT0: "XAUt0", WBTC: "WBTC", WETH: "WETH" };

/** A raw token amount in whole tokens: USDT with cents, others up to 6 significant digits. */
export function fmtToken(raw: bigint | string, asset: AssetId): string {
  const n = Number(formatUnits(BigInt(raw), TOKENS[asset].decimals));
  return asset === "USDT" ? n.toFixed(2) : n.toLocaleString("en-US", { maximumSignificantDigits: 6 });
}

/** One trade leg: what it gave and got once settled, else its USD size. Orders never have USDT as the asset. */
export function legText(t: Trade): string {
  const name = `${ASSET_LABEL[t.asset]}${TICKER[t.asset] ? ` (${TICKER[t.asset]})` : ""}`;
  if (t.status === "failed") return `Tried to ${t.side} ${usd(t.usd)} of ${ASSET_LABEL[t.asset]}`;
  if (t.status === "pending") return `${t.side === "sell" ? "Selling" : "Buying"} ${usd(t.usd)} of ${ASSET_LABEL[t.asset]}`;
  if (t.amountOut == null || t.amountIn == null) return `${t.side === "sell" ? "Sold" : "Bought"} ${usd(t.usd)} of ${ASSET_LABEL[t.asset]}`;
  return t.side === "sell"
    ? `Sold ${fmtToken(t.amountIn, t.asset)} ${name} for ${fmtToken(t.amountOut, "USDT")} USDT`
    : `Bought ${fmtToken(t.amountOut, t.asset)} ${name} for ${fmtToken(t.amountIn, "USDT")} USDT`;
}

/** Cents, rounded down: a maximum shown as "$30.82" when it is $30.8150 would be refused on Review. */
export const floorCents = (n: number) => Math.floor(n * 100 + 1e-9) / 100;

/** Why part of the portfolio can't be withdrawn as USDT today, one line per reason (withdraw form). */
export function waitingLine(w: Waiting, now: number): string {
  const name = w.asset ? ASSET_LABEL[w.asset] : "";
  switch (w.reason) {
    case "price_gap": return `${name} (${usd(w.usd)}) can't be sold right now: its pool price is more than 0.5% below the market price. Try again later, or send it as ${w.asset ? TICKER[w.asset] ?? name : name}.`;
    case "below_guard_min": return `${name} (${usd(w.usd)}) is under the guard's $1 minimum per sale.`;
    case "daily_limit": return `${usd(w.usd)} is over today's trade allowance. It resets ${resetText(now)}.`;
    case "no_swaps": return `No swaps left today. They reset ${resetText(now)}.`;
    case "no_limits": return `${usd(w.usd)} can't be sold: the guard has no trade limits for this wallet. Renew access to set them.`;
  }
}

/** A reviewed withdrawal is signed only while every sell's deadline is at least 30 s away: the guard rejects later ones. */
export const reviewExpired = (deadlines: string[], nowMs: number) => deadlines.some((d) => Number(d) * 1000 - nowMs < 30_000);

/** A typed token amount in raw units; null when empty, malformed, negative or more precise than the token (never rounded). */
export function parseAmount(s: string, decimals: number): bigint | null {
  if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s) || (s.split(".")[1] ?? "").length > decimals) return null;
  return parseUnits(s, decimals);
}

export type NextCheck = {
  when: string;
  orders: (Portfolio["gaps"][number] & { waits: boolean })[];
  /** On a skip: the largest gap against the size a trade needs. */
  meter: { largest: number; min: number } | null;
};

/** What the agent's next check does with each gap, or why it does nothing; null when there is nothing to explain. */
export function nextCheck(d: Portfolio, now: number): NextCheck | null {
  if (!isRunning(d) || d.legacy || !d.gaps.length || d.trades.some((t) => t.status === "pending")) return null;
  const orders = d.gaps.map((g) => ({ ...g, waits: g.usd < d.minTradeUsd }));
  if (d.next === "orders_too_small") return { when: "No trade on the next check", orders, meter: { largest: d.gaps[0].usd, min: d.minTradeUsd } };
  const when = d.next === "drift" || d.next === "initial" ? "On the next check"
    : d.next === "cooldown" ? "After the 1-hour pause between rebalances"
    : d.next === "no_notional_left" ? `After the daily limit resets ${resetText(now)}` : null;
  return when ? { when, orders, meter: null } : null;
}
