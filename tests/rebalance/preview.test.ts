import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { PRESETS } from "@/lib/config";
import { afterSetup, previewRebalance } from "@/lib/rebalance/preview";

const prices = { USDT: 1, XAUT0: 4000, WBTC: 90000, WETH: 3000, CELO: 0.3 };
const usdt = (n: number) => BigInt(n * 1e6);
const shape = (p: ReturnType<typeof previewRebalance>) => p.days.map((d) => d.orders.map((o) => [o.asset, o.side, +o.usd.toFixed(2)]));

describe("previewRebalance", () => {
  it("a $50 Balanced wallet: largest gaps on day 1 within the $25 limit, the rest on day 2", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(50) }, prices, targets: PRESETS.balanced, minTradeUsd: 2 });
    expect(p.capUsd).toBeCloseTo(25, 6);
    expect(shape(p)).toEqual([[["XAUT0", "buy", 12.5], ["WBTC", "buy", 10], ["WETH", "buy", 2.5]], [["WETH", "buy", 5]]]);
    expect(p.settled).toBe(true);
    expect(p.poolFeesUsd).toBeCloseTo(12.5 * 0.003 + 10 * 0.003 + 7.5 * 0.0001, 4);
    expect(p.days[1].weights.WETH).toBeCloseTo(1500, 0);
  });
  it("uses the daily limit the setup sets, which is fixed before the grant fee leaves the wallet", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(50) }, prices, targets: PRESETS.balanced, minTradeUsd: 2, capUsd: 26 });
    expect(p.capUsd).toBe(26);
    expect(shape(p)[0]).toEqual([["XAUT0", "buy", 12.5], ["WBTC", "buy", 10], ["WETH", "buy", 3.5]]);
  });
  it("Defensive fits in one day", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(50) }, prices, targets: PRESETS.defensive, minTradeUsd: 2 });
    expect(p.days).toHaveLength(1);
    expect(p.settled).toBe(true);
  });
  it("sells an overweight holding before buying", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(10), XAUT0: 10_000n }, prices, targets: PRESETS.balanced, minTradeUsd: 2 }); // $50, 80% gold
    expect(p.days[0].orders[0]).toMatchObject({ asset: "XAUT0", side: "sell" });
  });
  it("nothing to preview under the $30 minimum", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(29) }, prices, targets: PRESETS.balanced, minTradeUsd: 2 });
    expect(p.days).toEqual([]);
    expect(p.settled).toBe(false);
  });
});

describe("previewRebalance for a running portfolio (mix change)", () => {
  // $100 near Balanced: WBTC 2 points under, inside its band.
  const near = { USDT: usdt(43), XAUT0: 6250n, WBTC: 20_000n, WETH: 4_666_666_666_666_666n };
  it("applies the band from the first run, as the tick does once a portfolio has traded", () => {
    expect(previewRebalance({ holdings: near, prices, targets: PRESETS.balanced, minTradeUsd: 2 }).days).toHaveLength(1); // a new setup trades every gap
    const p = previewRebalance({ holdings: near, prices, targets: PRESETS.balanced, minTradeUsd: 2, running: true });
    expect([p.days, p.settled]).toEqual([[], true]);
  });
  it("keeps going down to the running floor", () => {
    const p = previewRebalance({ holdings: { USDT: usdt(25) }, prices, targets: PRESETS.growth, minTradeUsd: 2, running: true });
    expect(p.days.length).toBeGreaterThan(0);
  });
});

describe("afterSetup", () => {
  it("takes both setup registrations from CELO, then keeps the reserve out of the mix", () => {
    const C = (n: string) => parseUnits(n, 18);
    expect(afterSetup({ USDT: usdt(50), CELO: C("40") }, C("22"), C("10")).CELO).toBe(C("8"));
    expect(afterSetup({ USDT: usdt(50), CELO: C("20") }, C("22"), C("10")).CELO).toBe(0n);
    expect(afterSetup({ USDT: usdt(50), CELO: C("40") }, C("22"), C("17")).CELO).toBe(C("1"));
  });
});
