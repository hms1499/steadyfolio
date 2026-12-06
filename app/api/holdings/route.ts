import { isAddress } from "viem";
import { OracleUnavailableError, readHoldings, readRegistrationFee, readTwapPrices } from "@/lib/chain/reads";
import { minTradeUsd } from "@/lib/config";
import { celoNeeds, keepOf, toCeloFees } from "@/lib/rebalance/fees";
import { investable, totalUsd } from "@/lib/rebalance/weights";

/** Public, read-only: raw balances (decimal strings), TWAP prices, investable total in USD, the agent's smallest order, Altana fee amounts. */
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  if (!wallet || !isAddress(wallet)) return Response.json({ error: "invalid wallet" }, { status: 400 });
  try {
    const [holdings, prices, fee] = await Promise.all([readHoldings(wallet), readTwapPrices(), readRegistrationFee().catch(() => null)]);
    const needs = celoNeeds(fee);
    return Response.json({
      holdings: Object.fromEntries(Object.entries(holdings).map(([a, v]) => [a, v.toString()])),
      prices,
      totalUsd: totalUsd(investable(holdings, keepOf(needs, holdings.CELO ?? 0n)), prices),
      minTradeUsd: minTradeUsd(),
      celoFees: toCeloFees(needs), // null: the fee read failed; the deposit gate stays closed
    });
  } catch (e) {
    if (e instanceof OracleUnavailableError) return Response.json({ error: "price oracle unavailable, try again" }, { status: 503 });
    throw e;
  }
}
