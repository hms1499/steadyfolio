import { sizeOrder } from "../../lib/agent/size";
import type { sizeByImpact } from "../../lib/chain/reads";
import type { Prices } from "../../lib/rebalance/weights";

// Task 7.1 uses the production sizing and slippage rules with the guard's 1 USDT test minimum.
export async function planGuardBatch(a: {
  sellAmount: bigint; prices: Prices; deadline: bigint; sizeByImpact: typeof sizeByImpact;
}) {
  const sizing = { ...a, minTradeUsd: 1 };
  const usd = Number(a.sellAmount) * (a.prices.XAUT0 ?? 0) / 1e6;
  const sell = await sizeOrder({ asset: "XAUT0", side: "sell", usd, amountIn: a.sellAmount }, sizing);
  if (!sell || sell.call.amountIn !== a.sellAmount) throw new Error("gold sell exceeds the impact limit or is too small");
  const buyAmount = 1_080_000n;
  if (sell.call.minOut < buyAmount) throw new Error("guaranteed sale proceeds do not cover the CELO buy");
  const buy = await sizeOrder({ asset: "CELO", side: "buy", usd: 1.08, amountIn: buyAmount }, sizing);
  if (!buy || buy.call.amountIn !== buyAmount) throw new Error("CELO buy exceeds the impact limit or is too small");
  return [sell.call, buy.call] as const;
}
