import { valueAtGrantUsd } from "@/lib/altana/client";
import { capsFromJson } from "@/lib/altana/session";
import { readAuthWallet } from "@/lib/auth";
import { dueAt } from "@/lib/agent/due";
import { OracleUnavailableError, readAllowances, readGuardLimits, readHoldings, readRegistrationFee, readTwapPrices } from "@/lib/chain/reads";
import { ASSETS, GUARD_TOKENS, GUARD_V1, minTradeUsd, PRESETS, type AssetId, type PresetId, type Targets } from "@/lib/config";
import { getRepo } from "@/lib/db/client";
import { mixChangedMessage } from "@/lib/notify/messages";
import { gapOrders, planRebalance } from "@/lib/rebalance/plan";
import { celoNeeds, keepOf, toCeloFees } from "@/lib/rebalance/fees";
import { investable, totalUsd, weightsBps } from "@/lib/rebalance/weights";

const err = (error: string, status: number) => Response.json({ error }, { status });
const LIMIT_UPDATE_RATIO = 1.5;

export async function GET(req: Request) {
  const wallet = readAuthWallet(req);
  if (!wallet) return err("unauthorized", 401);
  const repo = getRepo();
  const portfolio = (await repo.getLivePortfolio(wallet)) ?? (await repo.getLastPortfolio(wallet));
  if (!portfolio) return err("no portfolio", 404);
  const [session, trades, notifications, feesUsd] = await Promise.all([
    repo.getActiveSession(wallet), repo.recentTrades(portfolio.id), repo.recentNotifications(portfolio.userId), repo.feesUsd(portfolio.id),
  ]);

  let holdings, prices, limits, fee;
  try {
    [holdings, prices, limits, fee] = await Promise.all([readHoldings(wallet), readTwapPrices(), readGuardLimits(wallet), readRegistrationFee().catch(() => null)]);
  } catch (e) {
    if (e instanceof OracleUnavailableError) return err("price oracle unavailable, try again", 503);
    throw e;
  }
  const needs = celoNeeds(fee);
  const inv = investable(holdings, keepOf(needs, holdings.CELO ?? 0n));
  const total = totalUsd(inv, prices);
  const minTrade = minTradeUsd();
  // The agent's own planner, so the dashboard says exactly what the next check will do.
  const plan = planRebalance({ holdings: inv, prices, targets: portfolio.targets as Targets, lastRebalanceAt: portfolio.lastRebalanceAt,
    now: new Date(), remainingNotionalUsd: limits.remainingNotionalUsd, minTradeUsd: minTrade });
  // A v1 wallet: its session was activated on guard v1, so the current guard has no limits for it (activation
  // always sets them on its own guard). Its owner batches (stop) must target v1.
  // Or a v1 portfolio whose session lapsed: its targets hold an asset outside the current mix (CELO).
  const legacy = (!!session && !limits.limitsSet) || Object.keys(portfolio.targets as Targets).some(a => !ASSETS.includes(a as AssetId));
  const atGrant = session ? valueAtGrantUsd(capsFromJson(session.caps)) : null;
  const guard = (legacy ? GUARD_V1 : process.env.GUARD_ADDRESS || null) as `0x${string}` | null;
  // The tokens a stop batch clears on that guard; read after `legacy` is known.
  const approvals = guard ? await readAllowances(wallet, guard, legacy ? ["USDT", "XAUT0", "CELO"] : GUARD_TOKENS) : null;

  return Response.json({
    wallet, // the signed-in wallet: the dashboard checks it matches the passkey it signs with
    portfolio: { id: portfolio.id, preset: portfolio.preset, status: portfolio.status, lastRebalanceAt: portfolio.lastRebalanceAt, lastCheckedAt: portfolio.lastCheckedAt },
    holdings: Object.fromEntries(Object.entries(holdings).map(([a, v]) => [a, v.toString()])),
    prices,
    totalUsd: total,
    weights: weightsBps(inv, prices),
    targets: portfolio.targets,
    trades,
    notifications,
    // Public fields only: secret_enc never leaves the server.
    session: session ? { address: session.address, publicKey: session.publicKey, status: session.status, expiresAt: session.expiresAt, caps: session.caps } : null,
    limits,
    celoFees: toCeloFees(needs),
    needsLimitUpdate: atGrant !== null && total > LIMIT_UPDATE_RATIO * atGrant,
    next: plan.reason,
    // Each holding's gap to target, largest first: the dashboard explains the next check (and a skip) with it.
    gaps: gapOrders(inv, prices, portfolio.targets as Targets).map(({ asset, side, usd }) => ({ asset, side, usd })).sort((a, b) => b.usd - a.usd),
    minTradeUsd: minTrade,
    legacy,
    guard, // owner batches (stop, withdraw, limits) target it
    approvals,
    feesUsd,
    nextCheckAt: new Date(dueAt(portfolio)).toISOString(),
  });
}

/** `{preset}` switches targets; `{status}` pauses/resumes the portfolio, or revokes it and deletes the session secret. */
export async function PATCH(req: Request) {
  const wallet = readAuthWallet(req);
  if (!wallet) return err("unauthorized", 401);
  const body = await req.json().catch(() => null);
  const { preset, status } = body ?? {};
  if (preset !== undefined && !Object.hasOwn(PRESETS, preset)) return err("unknown preset", 400);
  if (status !== undefined && !["active", "paused", "revoked"].includes(status)) return err("unknown status", 400);
  if (preset === undefined && status === undefined) return err("nothing to change", 400);

  const repo = getRepo();
  const portfolio = await repo.getLivePortfolio(wallet);
  if (!portfolio) return err("no portfolio", 404);
  if (status === "revoked") {
    const session = await repo.getActiveSession(wallet);
    if (session) await repo.setSessionStatus(session.id, "revoked");
  }
  await repo.updatePortfolio(portfolio.id, {
    ...(preset !== undefined ? { preset, targets: PRESETS[preset as PresetId] } : {}),
    ...(status !== undefined ? { status } : {}),
  });
  if (preset !== undefined && preset !== portfolio.preset) await repo.addNotification(portfolio.userId, mixChangedMessage(portfolio.preset, preset));
  return Response.json({ ok: true });
}
