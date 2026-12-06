import { sellQuotes } from "@/lib/agent/size";
import { readAuthWallet } from "@/lib/auth";
import { encodePath } from "@/lib/chain/path";
import { OracleUnavailableError, readGuardLimits, readHoldings, readRegistrationFee, readTwapPrices, sizeByImpact } from "@/lib/chain/reads";
import { ROUTES, TOKENS, type Targets } from "@/lib/config";
import { getRepo } from "@/lib/db/client";
import { mergeWaiting, planWithdrawToUsdt, type Waiting } from "@/lib/rebalance/plan";
import { celoNeeds, keepOf } from "@/lib/rebalance/fees";
import { investable, totalUsd } from "@/lib/rebalance/weights";

const err = (error: string, status: number) => Response.json({ error }, { status });
const DEADLINE_SEC = 600;

/** Everything both handlers plan from: investable holdings, prices, live sell quotes and the guard's allowance today. */
async function load(req: Request) {
  const wallet = readAuthWallet(req);
  if (!wallet) return err("unauthorized", 401);
  const guard = process.env.GUARD_ADDRESS;
  if (!guard) return err("server misconfigured", 500);
  const portfolio = await getRepo().getLivePortfolio(wallet);
  if (!portfolio) return err("no portfolio", 404);
  try {
    const [held, prices, limits, fee] = await Promise.all([readHoldings(wallet), readTwapPrices(), readGuardLimits(wallet), readRegistrationFee().catch(() => null)]);
    const holdings = investable(held, keepOf(celoNeeds(fee), held.CELO ?? 0n)); // fee unknown: no CELO is sold
    const sellable = await sellQuotes(holdings, prices, sizeByImpact);
    const base = {
      holdings, prices, sellable, targets: portfolio.targets as Targets, swapsLeft: limits.swapsLeft,
      remainingNotionalUsd: limits.limitsSet ? limits.remainingNotionalUsd : 0,
    };
    // No limits on the guard: nothing can be sold until access is renewed, so no "resets at 00:00" promise.
    const why = (w: Waiting[]) => (limits.limitsSet ? w : mergeWaiting(w, "no_limits"));
    return { guard, base, why, totalUsd: totalUsd(holdings, prices) };
  } catch (e) {
    if (e instanceof OracleUnavailableError) return err("price oracle unavailable, try again", 503);
    throw e;
  }
}

/** Today's withdraw maximum and what has to wait, for the form to show before the user types an amount. */
export async function GET(req: Request) {
  const l = await load(req);
  if (l instanceof Response) return l;
  const { maxUsd, waiting } = planWithdrawToUsdt({ ...l.base, usd: "max" });
  return Response.json({ maxUsd, totalUsd: l.totalUsd, waiting: l.why(waiting) });
}

/**
 * 10.6 Withdraw to USDT: guard sells planned within every guard rule + the USDT amount the owner batch may transfer.
 * The browser signs buildWithdrawCalls with it. The CELO reserve (live, from Altana's fee) is never sold.
 */
export async function POST(req: Request) {
  const body = await req.clone().json().catch(() => null);
  const max = body?.max === true;
  const usd = body?.usd;
  if (!max && (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0)) return err("invalid amount", 400);
  const l = await load(req);
  if (l instanceof Response) return l;

  const plan = planWithdrawToUsdt({ ...l.base, usd: max ? "max" : usd });
  if (!max && usd > plan.maxUsd) return Response.json({ error: "over_max", maxUsd: plan.maxUsd, waiting: l.why(plan.waiting) }, { status: 409 });
  if (plan.transferUsdtRaw <= 0n) return err("nothing to withdraw", 400);

  const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SEC).toString();
  return Response.json({
    guard: l.guard, usdt: TOKENS.USDT.address, transferUsdtRaw: plan.transferUsdtRaw.toString(),
    sells: plan.sells.map((o) => {
      const r = ROUTES[o.asset].sell;
      return { path: encodePath(r.tokens, r.fees), amountIn: o.amountIn.toString(), minOut: o.minOut.toString(), deadline };
    }),
  });
}
