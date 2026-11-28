import { isAddress, parseUnits } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { capsFor } from "@/lib/altana/client";
import { capsToJson } from "@/lib/altana/session";
import { OracleUnavailableError, readHoldings, readTwapPrices } from "@/lib/chain/reads";
import { CELO_FEE_RESERVE, RULES, TOKENS } from "@/lib/config";
import { seal } from "@/lib/crypto/sealed";
import { getRepo } from "@/lib/db/client";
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

  const now = Date.now();
  if (!ipAllowed(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown", now)) return err("too many requests", 429);
  const repo = getRepo();
  if (await repo.countSessionsSince(wallet, new Date(now - HOUR_MS)) >= MAX_PER_HOUR) return err("too many requests", 429);

  let holdings, prices;
  try {
    [holdings, prices] = await Promise.all([readHoldings(wallet), readTwapPrices()]);
  } catch (e) {
    if (e instanceof OracleUnavailableError) return err("price oracle unavailable, try again", 503);
    throw e;
  }
  const total = totalUsd(investable(holdings), prices);
  if (total < RULES.minPortfolioUsd) return err("below_minimum", 400);

  const caps = capsToJson(capsFor(holdings, prices, CELO_FEE_RESERVE));
  const expiry = Math.floor(now / 1000) + RULES.sessionDays * 86400;
  const secret = generatePrivateKey();
  const account = privateKeyToAccount(secret);
  await repo.createPendingSession(wallet, account.address, seal(secret, encKey, account.address.toLowerCase()), {
    caps, expiresAt: new Date(expiry * 1000), publicKey: account.publicKey,
  });
  // Guard maxNotionalPerDay = 50% of portfolio value, in USDT raw units (spec 5).
  const maxNotionalPerDayUsdt = parseUnits(((total * RULES.capShareBps) / 10000).toFixed(TOKENS.USDT.decimals), TOKENS.USDT.decimals).toString();
  return Response.json({ sessionAddress: account.address, sessionPublicKey: account.publicKey, caps, expiry, guard, maxNotionalPerDayUsdt });
}
