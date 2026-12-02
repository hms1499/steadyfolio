import { isAddress } from "viem";
import { OracleUnavailableError, readHoldings, readTwapPrices } from "@/lib/chain/reads";
import { minTradeUsd } from "@/lib/config";
import { investable, totalUsd } from "@/lib/rebalance/weights";

/** Public, read-only: raw balances (decimal strings), TWAP prices, investable total in USD, the agent's smallest order. */
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  if (!wallet || !isAddress(wallet)) return Response.json({ error: "invalid wallet" }, { status: 400 });
  try {
    const [holdings, prices] = await Promise.all([readHoldings(wallet), readTwapPrices()]);
    return Response.json({
      holdings: Object.fromEntries(Object.entries(holdings).map(([a, v]) => [a, v.toString()])),
      prices,
      totalUsd: totalUsd(investable(holdings), prices),
      minTradeUsd: minTradeUsd(),
    });
  } catch (e) {
    if (e instanceof OracleUnavailableError) return Response.json({ error: "price oracle unavailable, try again" }, { status: 503 });
    throw e;
  }
}
