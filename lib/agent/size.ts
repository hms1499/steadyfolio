import type { GuardCall } from "@/lib/altana/server";
import { encodePath } from "@/lib/chain/path";
import type { sizeByImpact } from "@/lib/chain/reads";
import { ROUTES, RULES, TOKENS, type AssetId } from "@/lib/config";
import type { Order } from "@/lib/rebalance/plan";
import type { Prices } from "@/lib/rebalance/weights";

type Risk = Exclude<AssetId, "USDT">;
const PRICE_SCALE = 10n ** 12n;

/** Expected output at the TWAP price, in raw units of the output token (reference for sizeByImpact). */
function twapOut(asset: Risk, side: "buy" | "sell", price: number): (a: bigint) => bigint {
  const p = BigInt(Math.round(price * 1e12));
  const u = 10n ** BigInt(TOKENS.USDT.decimals);
  const x = 10n ** BigInt(TOKENS[asset].decimals);
  return side === "sell" ? (a) => (a * p * u) / (x * PRICE_SCALE) : (a) => (a * x * PRICE_SCALE) / (p * u);
}

/**
 * Sizes one order against the live quote (halving while impact > limit) and builds its guard call with
 * minOut = quote − slippage. Null when the impact stays too high or the trade ends up below minTradeUsd.
 */
export async function sizeOrder(o: Order, a: { prices: Prices; deadline: bigint; minTradeUsd: number; sizeByImpact: typeof sizeByImpact })
  : Promise<{ order: Order; call: GuardCall } | null> {
  const asset = o.asset as Risk;
  const route = ROUTES[asset][o.side];
  const path = encodePath(route.tokens, route.fees);
  const s = await a.sizeByImpact(path, o.amountIn, twapOut(asset, o.side, a.prices[asset]!));
  const usd = (o.usd * Number(s.amountIn)) / Number(o.amountIn);
  if (!s.withinLimit || s.quote === 0n || usd < a.minTradeUsd) return null; // R19: remainder next tick
  const minOut = (s.quote * BigInt(10000 - RULES.slippageBps)) / 10000n;
  return { order: { ...o, amountIn: s.amountIn, usd }, call: { path, amountIn: s.amountIn, minOut, deadline: a.deadline } };
}
