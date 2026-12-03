import { describe, expect, it } from "vitest";
import { PRESETS } from "@/lib/config";
import { driftedWeights, gapText, rebalanceSteps } from "@/app/_landing/demo";

const balanced = PRESETS.balanced;

describe("driftedWeights", () => {
  it("is the target when the gold price has not moved", () => {
    expect(driftedWeights(balanced, 0)).toEqual(balanced);
  });
  it("re-weights the whole mix after a gold move and still sums to 100%", () => {
    const w = driftedWeights(balanced, 35);
    expect(w.XAUT0).toBeCloseTo(3103.4, 1); // 25 * 1.35 / 108.75
    expect(w.USDT).toBeCloseTo(3678.2, 1);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(10000, 6);
  });
});

describe("rebalanceSteps", () => {
  it("does nothing while every asset is inside its band", () => {
    expect(rebalanceSteps(balanced, driftedWeights(balanced, 20)).outOfBand).toEqual([]);
  });
  it("sells the asset over target for USDT, then buys the ones under target", () => {
    const s = rebalanceSteps(balanced, driftedWeights(balanced, 35));
    expect(s.outOfBand).toEqual(["XAUT0"]);
    expect(s.sells).toEqual(["XAUT0"]);
    expect(s.buys).toEqual(["WBTC", "WETH"]);
    expect(s.afterSells.XAUT0).toBe(2500);
    expect(s.afterSells.USDT).toBeCloseTo(3678.2 + 603.4, 1); // the gold sold lands in USDT
  });
  it("buys gold back after it falls, funded by the others", () => {
    const s = rebalanceSteps(balanced, driftedWeights(balanced, -35));
    expect(s.outOfBand).toEqual(["XAUT0"]);
    expect(s.sells).toEqual(["WBTC", "WETH"]);
    expect(s.buys).toEqual(["XAUT0"]);
  });
});

describe("gapText", () => {
  it("signs a real gap and drops the sign when it rounds to zero", () => {
    expect(gapText(2.84)).toBe("+2.8 pts");
    expect(gapText(-1.6)).toBe("−1.6 pts");
    expect(gapText(0)).toBe("0.0 pts");
    expect(gapText(-0.04)).toBe("0.0 pts");
  });
});
