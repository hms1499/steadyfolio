import { ASSETS, RULES, TOKENS } from "@/lib/config";
import { investable, totalUsd, type Holdings, type Prices } from "@/lib/rebalance/weights";
import type { SpendCap } from "./session";

const CAP_FACTOR = (RULES.capShareBps * (10000 + RULES.capBufferBps)) / 1e8; // 50% + 10% buffer = 0.55

/**
 * Spec 6.1.1: per portfolio token, a daily cap of 50% of the portfolio value at grant (in that token) + 10%;
 * CELO always gets `celoFeeCapRaw` on top for relay fees (executeOrders pays fees in CELO).
 */
export function capsFor(holdings: Holdings, prices: Prices, celoFeeCapRaw: bigint): SpendCap[] {
  const capUsd = totalUsd(investable(holdings), prices) * CAP_FACTOR;
  const caps: SpendCap[] = ASSETS.map((a) => {
    const p = prices[a];
    if (!p || !Number.isFinite(p) || p <= 0) throw new Error(`capsFor: no price for ${a}`);
    const raw = BigInt(Math.round((capUsd / p) * 10 ** TOKENS[a].decimals));
    return { token: TOKENS[a].address, limit: a === "CELO" ? raw + celoFeeCapRaw : raw, period: "day" };
  });
  if (!ASSETS.includes("CELO")) caps.push({ token: TOKENS.CELO.address, limit: celoFeeCapRaw, period: "day" });
  return caps;
}

/** Portfolio value at grant, read back from the USDT cap (USDT is in every preset, price 1): no extra column. */
export function valueAtGrantUsd(caps: readonly { token?: `0x${string}`; limit: bigint }[]): number | null {
  const usdt = caps.find((c) => c.token?.toLowerCase() === TOKENS.USDT.address.toLowerCase());
  return usdt ? Number(usdt.limit) / 10 ** TOKENS.USDT.decimals / CAP_FACTOR : null;
}
