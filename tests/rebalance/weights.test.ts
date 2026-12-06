import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { investable, valuesUsd, totalUsd, weightsBps, maxDriftBps, bandBps, outOfBand } from "@/lib/rebalance/weights";

const prices = { USDT: 1, XAUT0: 4000, CELO: 0.061 };
const KEEP = 10n * 10n ** 18n;

describe("weights", () => {
  it("investable keeps only the CELO above the kept 10 CELO", () => {
    expect(investable({ CELO: 141n * 10n ** 18n }, KEEP).CELO).toBe(131n * 10n ** 18n);
    expect(investable({ CELO: 9n * 10n ** 18n }, KEEP).CELO).toBe(0n);
    expect(investable({ USDT: 5n, WBTC: 7n, WETH: 8n }, KEEP)).toEqual({ USDT: 5n, WBTC: 7n, WETH: 8n });
  });
  it("investable keeps the live reserve when it is above the floor", () => {
    expect(investable({ CELO: 20n * 10n ** 18n }, 17n * 10n ** 18n).CELO).toBe(3n * 10n ** 18n);
    expect(investable({ CELO: 12n * 10n ** 18n }, 17n * 10n ** 18n).CELO).toBe(0n);
  });
  it("weightsBps ~ 4000/3000/3000", () => {
    const h = investable({
      USDT: 40_000000n,
      XAUT0: 7500n, // 0.0075 * 4000 = $30
      CELO: parseUnits("491.803278688524590163", 18) + 10n * 10n ** 18n,
    }, KEEP);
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
  it("band is 5 points or a quarter of the target, whichever is smaller (5/25 rule)", () => {
    expect(bandBps(6000)).toBe(500);
    expect(bandBps(3000)).toBe(500);
    expect(bandBps(1000)).toBe(250);
    expect(bandBps(0)).toBe(500); // an asset outside the targets keeps the absolute band
  });
  it("outOfBand uses each asset's own band", () => {
    const def = { USDT: 6000, XAUT0: 3000, CELO: 1000 };
    expect(outOfBand({ USDT: 6300, XAUT0: 3000, CELO: 700 }, def)).toBe(true); // CELO 3 points under a 10% target
    expect(outOfBand({ USDT: 6200, XAUT0: 3000, CELO: 800 }, def)).toBe(false); // 2 points: inside 2.5
    expect(outOfBand({ USDT: 4000, XAUT0: 3400, CELO: 2600 }, { USDT: 4000, XAUT0: 3000, CELO: 3000 })).toBe(false);
    expect(outOfBand({ USDT: 4000, XAUT0: 3600, CELO: 2400 }, { USDT: 4000, XAUT0: 3000, CELO: 3000 })).toBe(true);
  });
  it("empty holdings total 0", () => {
    expect(totalUsd({}, prices)).toBe(0);
    expect(weightsBps({}, prices)).toEqual({});
  });
});
