import { sizeOrder } from "@/lib/agent/size";
import type { GuardCall } from "@/lib/altana/server";
import { readAuthWallet } from "@/lib/auth";
import { OracleUnavailableError, readGuardLimits, readHoldings, readTwapPrices, sizeByImpact } from "@/lib/chain/reads";
import { TOKENS, type Targets } from "@/lib/config";
import { getRepo } from "@/lib/db/client";
import { planWithdrawToUsdt } from "@/lib/rebalance/plan";
import { investable } from "@/lib/rebalance/weights";

const err = (error: string, status: number) => Response.json({ error }, { status });
const DEADLINE_SEC = 600;

/**
 * 10.6 Withdraw to USDT: sized guard sells + the USDT amount the owner batch may transfer. The browser signs
 * buildWithdrawCalls with it. The CELO_KEEP reserve (10 CELO) is never sold.
 */
export async function POST(req: Request) {
  const wallet = readAuthWallet(req);
  if (!wallet) return err("unauthorized", 401);
  const guard = process.env.GUARD_ADDRESS;
  if (!guard) return err("server misconfigured", 500);
  const body = await req.json().catch(() => null);
  const usd = body?.usd;
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return err("invalid amount", 400);

  const portfolio = await getRepo().getLivePortfolio(wallet);
  if (!portfolio) return err("no portfolio", 404);
  let held, prices, limits;
  try {
    [held, prices, limits] = await Promise.all([readHoldings(wallet), readTwapPrices(), readGuardLimits(wallet)]);
  } catch (e) {
    if (e instanceof OracleUnavailableError) return err("price oracle unavailable, try again", 503);
    throw e;
  }
  const holdings = investable(held);
  const plan = planWithdrawToUsdt({ holdings, prices, targets: portfolio.targets as Targets, usd });
  const sellUsd = plan.sells.reduce((s, o) => s + o.usd, 0);
  if (plan.sells.length && (!limits.limitsSet || sellUsd > limits.remainingNotionalUsd || plan.sells.length > limits.swapsLeft))
    return err("daily_limit", 409);

  const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SEC);
  const calls: GuardCall[] = [];
  for (const o of plan.sells) {
    const s = await sizeOrder(o, { prices, deadline, minTradeUsd: 0, sizeByImpact });
    if (!s || s.call.amountIn !== o.amountIn) return err("too_large", 409); // impact too high for one step
    calls.push(s.call);
  }
  // The batch is atomic: transfer at most what the sells are guaranteed to leave us (quote-based minOut).
  const guaranteed = (holdings.USDT ?? 0n) + calls.reduce((s, c) => s + c.minOut, 0n);
  const transfer = plan.transferUsdtRaw < guaranteed ? plan.transferUsdtRaw : guaranteed;
  if (transfer <= 0n) return err("nothing to withdraw", 400);

  return Response.json({
    guard, usdt: TOKENS.USDT.address, transferUsdtRaw: transfer.toString(),
    sells: calls.map((c) => ({ path: c.path, amountIn: c.amountIn.toString(), minOut: c.minOut.toString(), deadline: c.deadline.toString() })),
  });
}
