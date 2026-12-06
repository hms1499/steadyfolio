import { isAddress, parseUnits } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { setupCookie, setupId } from "@/lib/altana/setup-cookie";
import { capsFor } from "@/lib/altana/client";
import { capsToJson } from "@/lib/altana/session";
import { OracleUnavailableError, readHoldings, readRegistrationFee, readTwapPrices } from "@/lib/chain/reads";
import { CELO_FEE_RESERVE, PRESETS, RULES, TOKENS } from "@/lib/config";
import { seal } from "@/lib/crypto/sealed";
import { getRepo } from "@/lib/db/client";
import { portfolioFloorUsd } from "@/lib/rebalance/plan";
import { celoNeeds } from "@/lib/rebalance/fees";
import { investable, totalUsd } from "@/lib/rebalance/weights";

const MAX_PER_HOUR = 5;
const HOUR_MS = 3600_000;
// shortcut: per-instance only (serverless instances don't share it), move to DB/KV if abused.
const byIp = new Map<string, number[]>();

function ipAllowed(ip: string, now: number): boolean {
  const recent = (byIp.get(ip) ?? []).filter((t) => t > now - HOUR_MS);
  if (recent.length >= MAX_PER_HOUR) return false;
  byIp.set(ip, [...recent, now]);
  return true;
}

const err = (error: string, status: number) => Response.json({ error }, { status });

/**
 * Spec 6.1 step 1: a fresh session key for `wallet`, sealed and stored pending. Returns only public data:
 * the address and public key (grantSession needs the public key for the descriptor) and the caps/expiry
 * the browser must grant, which activation later copies from this row, plus the guard and its daily notional
 * for the onboarding batch.
 */
export async function POST(req: Request) {
  const encKey = process.env.SESSION_ENC_KEY;
  const guard = process.env.GUARD_ADDRESS;
  if (!encKey || !guard) return err("server misconfigured", 500);
  const body = await req.json().catch(() => null);
  const wallet = body?.wallet;
  if (typeof wallet !== "string" || !isAddress(wallet)) return err("invalid wallet", 400);

  const preset = body?.preset;
  if (preset !== undefined && (typeof preset !== "string" || !Object.hasOwn(PRESETS, preset))) return err("unknown preset", 400);
  const repo = getRepo();
  if (preset) {
    const previous = setupId(req, wallet);
    if (previous && (await repo.getSetup(wallet, previous))?.status === "pending") return err("setup already started", 409);
    if (await repo.getLivePortfolio(wallet)) return err("portfolio already exists", 409);
  }
  const now = Date.now();
  if (!ipAllowed(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown", now)) return err("too many requests", 429);
  if (await repo.countSessionsSince(wallet, new Date(now - HOUR_MS)) >= MAX_PER_HOUR) return err("too many requests", 429);

  let holdings, prices, fee;
  try {
    [holdings, prices, fee] = await Promise.all([readHoldings(wallet), readTwapPrices(), readRegistrationFee().catch(() => null)]);
  } catch (e) {
    if (e instanceof OracleUnavailableError) return err("price oracle unavailable, try again", 503);
    throw e;
  }
  // The caps last 30 days and the grant itself pays the fee: never size them without the live reserve.
  const needs = celoNeeds(fee);
  if (!needs) return err("Altana fee unavailable, try again", 503);
  const total = totalUsd(investable(holdings, needs.keepWei), prices);
  // A renewal (no preset) of a portfolio that has traded only needs the running floor; new setups need $30.
  const running = !preset && (await repo.getLivePortfolio(wallet))?.lastRebalanceAt != null;
  if (total < portfolioFloorUsd(running)) return err("below_minimum", 400);

  const caps = capsToJson(capsFor(holdings, prices, CELO_FEE_RESERVE, needs.keepWei));
  const expiry = Math.floor(now / 1000) + RULES.sessionDays * 86400;
  const secret = generatePrivateKey();
  const account = privateKeyToAccount(secret);
  const maxNotionalPerDayUsdt = parseUnits(((total * RULES.capShareBps) / 10000).toFixed(TOKENS.USDT.decimals), TOKENS.USDT.decimals).toString();
  const id = await repo.createPendingSession(wallet, account.address, seal(secret, encKey, account.address.toLowerCase()), {
    caps, expiresAt: new Date(expiry * 1000), publicKey: account.publicKey,
    setup: preset ? { preset, guard: guard as `0x${string}`, maxNotionalPerDayUsdt } : undefined,
  });
  return Response.json({ sessionAddress: account.address, sessionPublicKey: account.publicKey, caps, expiry, guard, maxNotionalPerDayUsdt },
    preset ? { headers: { "set-cookie": setupCookie(wallet, id) } } : undefined);
}
