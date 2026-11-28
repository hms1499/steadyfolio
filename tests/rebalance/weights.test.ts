import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { investable, valuesUsd, totalUsd, weightsBps, maxDriftBps } from "@/lib/rebalance/weights";

const prices = { USDT: 1, XAUT0: 4000, CELO: 0.061 };

describe("weights", () => {
  it("investable subtracts exactly 1 CELO and floors at 0", () => {
    expect(investable({ USDT: 5n, CELO: 3n * 10n ** 18n }).CELO).toBe(2n * 10n ** 18n);
    expect(investable({ CELO: 5n * 10n ** 17n }).CELO).toBe(0n);
    expect(investable({ USDT: 5n, CELO: 10n ** 19n }, 2).CELO).toBeUndefined();
  });
  it("weightsBps ~ 4000/3000/3000", () => {
    const h = investable({
      USDT: 40_000000n,
      XAUT0: 7500n, // 0.0075 * 4000 = $30
      CELO: parseUnits("491.803278688524590163", 18) + 10n ** 18n,
    });
    const w = weightsBps(h, prices);
    expect(Math.abs(w.USDT! - 4000)).toBeLessThanOrEqual(1);
    expect(Math.abs(w.XAUT0! - 3000)).toBeLessThanOrEqual(1);
    expect(Math.abs(w.CELO! - 3000)).toBeLessThanOrEqual(1);
    expect(totalUsd(h, prices)).toBeCloseTo(100, 4);
    expect(valuesUsd(h, prices).XAUT0).toBeCloseTo(30, 6);
  });
  it("maxDriftBps is the largest absolute difference", () => {
    expect(maxDriftBps({ USDT: 5000, XAUT0: 2000, CELO: 3000 }, { USDT: 4000, XAUT0: 3000, CELO: 3000 })).toBe(1000);
    expect(maxDriftBps({ USDT: 3000, XAUT0: 3000, CELO: 4000 }, { USDT: 4000, XAUT0: 3000, CELO: 3000 })).toBe(1000);
  });
  it("empty holdings total 0", () => {
    expect(totalUsd({}, prices)).toBe(0);
    expect(weightsBps({}, prices)).toEqual({});
  });
});
