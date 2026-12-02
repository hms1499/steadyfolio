import { describe, expect, it } from "vitest";
import { meanTick, tickToUsdtPrice } from "@/lib/chain/reads";

describe("tick -> USDT price", () => {
  // price 3000 USDT per token, USDT token1 (6) / token0 (6): raw ratio 3000
  const t = Math.round(Math.log(3000) / Math.log(1.0001));
  it("USDT token1, 6/6", () => expect(tickToUsdtPrice(t, false, 6, 6)).toBeCloseTo(3000, -1));
  it("USDT token0, 6/6", () => expect(tickToUsdtPrice(-t, true, 6, 6)).toBeCloseTo(3000, -1));
  // 0.25 USDT per CELO(18): token1/token0 raw = 0.25 * 1e6/1e18
  const tc = Math.round(Math.log(0.25 * 1e-12) / Math.log(1.0001));
  it("CELO token0 (18), USDT token1 (6)", () => expect(tickToUsdtPrice(tc, false, 18, 6)).toBeCloseTo(0.25, 2));
  it("USDT token0 (6), CELO token1 (18)", () => expect(tickToUsdtPrice(-tc, true, 6, 18)).toBeCloseTo(0.25, 2));
  // 100000 USDT per WBTC(8): WBTC token0, USDT token1, raw ratio 100000 * 1e6 / 1e8
  const tb = Math.round(Math.log(100000 * 1e-2) / Math.log(1.0001));
  it("WBTC token0 (8), USDT token1 (6)", () => expect(tickToUsdtPrice(tb, false, 8, 6)).toBeCloseTo(100000, -2));
  it("mean tick rounds toward -inf", () => {
    expect(meanTick(-1801n, 1800)).toBe(-2);
    expect(meanTick(-1800n, 1800)).toBe(-1);
    expect(meanTick(1801n, 1800)).toBe(1);
  });
});
