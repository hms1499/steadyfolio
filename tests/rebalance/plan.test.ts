import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { investable, type Holdings } from "@/lib/rebalance/weights";
import { PRESETS } from "@/lib/config";
import { planRebalance, fundBuys, planWithdrawToUsdt, type Order } from "@/lib/rebalance/plan";

const prices = { USDT: 1, XAUT0: 4000, CELO: 0.5 };
const balanced = { USDT: 4000, XAUT0: 3000, CELO: 3000 };
const now = new Date("2026-12-01T12:00:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000);
const base = { prices, targets: balanced, now, remainingNotionalUsd: 1000, minTradeUsd: 2 };
const celo = (n: string) => parseUnits(n, 18);
// $100: USDT 20, XAUT0 $50 (0.0125), CELO $30 (60) -> XAUT0 overweight, USDT underweight
const drifted = { USDT: 20_000000n, XAUT0: 12500n, CELO: celo("60") };

describe("planRebalance", () => {
  it("below_minimum under $30", () => {
    expect(planRebalance({ ...base, holdings: { USDT: 29_000000n }, lastRebalanceAt: null })).toEqual({ action: "skip", reason: "below_minimum" });
  });
  it("initial buys from all-USDT", () => {
    const p = planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.reason).toBe("initial");
    expect(p.orders.map((o) => [o.asset, o.side])).toEqual([["XAUT0", "buy"], ["CELO", "buy"]]);
    for (const o of p.orders) { expect(o.usd).toBeCloseTo(30, 6); expect(o.amountIn).toBe(30_000000n); }
  });
  it("in_band", () => {
    const h = { USDT: 40_000000n, XAUT0: 7500n, CELO: celo("60") };
    expect(planRebalance({ ...base, holdings: h, lastRebalanceAt: ago(99999) })).toEqual({ action: "skip", reason: "in_band" });
  });
  it("a small target trades on relative drift (5/25 rule)", () => {
    // Defensive, $100: CELO $7 vs 10% target is 3 points off, inside 5 but outside a quarter of 10.
    const h = { USDT: 63_000000n, XAUT0: 7500n, CELO: celo("14") };
    const p = planRebalance({ ...base, targets: { USDT: 6000, XAUT0: 3000, CELO: 1000 }, holdings: h, lastRebalanceAt: ago(7200) });
    expect(p).toMatchObject({ action: "trade", reason: "drift" });
  });
  it("cooldown", () => {
    expect(planRebalance({ ...base, holdings: drifted, lastRebalanceAt: ago(1800) })).toEqual({ action: "skip", reason: "cooldown" });
  });
  it("drift: sells before buys, sells in asset units", () => {
    // $80: USDT 20, XAUT0 $50, CELO $10 -> sell $26 XAUT0, buy $14 CELO
    const h = { USDT: 20_000000n, XAUT0: 12500n, CELO: celo("20") };
    const p = planRebalance({ ...base, holdings: h, lastRebalanceAt: ago(7200) });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.reason).toBe("drift");
    expect(p.orders.map((o) => o.side)).toEqual(["sell", "buy"]);
    expect(p.orders[0]).toMatchObject({ asset: "XAUT0", side: "sell", amountIn: 6500n });
    expect(p.orders[0].usd).toBeCloseTo(26, 6);
    expect(p.orders[1]).toMatchObject({ asset: "CELO", side: "buy", amountIn: 14_000000n });
  });
  it("USDT deposit -> buys only", () => {
    const h = { USDT: 100_000000n, XAUT0: 7500n, CELO: celo("60") };
    const p = planRebalance({ ...base, holdings: h, lastRebalanceAt: ago(7200) });
    expect(p.action).toBe("trade");
    if (p.action === "trade") expect(p.orders.every((o) => o.side === "buy")).toBe(true);
  });
  it("tiny orders dropped -> orders_too_small", () => {
    expect(planRebalance({ ...base, holdings: drifted, lastRebalanceAt: ago(7200), minTradeUsd: 50 })).toEqual({ action: "skip", reason: "orders_too_small" });
  });
  it("clips to remaining notional", () => {
    const p = planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, remainingNotionalUsd: 30 });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.orders.reduce((s, o) => s + o.usd, 0)).toBeCloseTo(30, 6);
    expect(p.orders.reduce((s, o) => s + o.amountIn, 0n)).toBeLessThanOrEqual(30_000000n);
  });
  it("no_notional_left", () => {
    expect(planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, remainingNotionalUsd: 0 })).toEqual({ action: "skip", reason: "no_notional_left" });
  });
});

describe("fundBuys", () => {
  const buys: Order[] = [
    { asset: "XAUT0", side: "buy", amountIn: 30_000000n, usd: 30 },
    { asset: "CELO", side: "buy", amountIn: 30_000000n, usd: 30 },
  ];
  it("scales down, never exceeds", () => {
    const out = fundBuys(buys, 40_000001n);
    expect(out.reduce((s, o) => s + o.amountIn, 0n)).toBeLessThanOrEqual(40_000001n);
    expect(out[0].usd).toBeCloseTo(20, 3);
  });
  it("unchanged when enough", () => expect(fundBuys(buys, 100_000000n)).toEqual(buys));
});

describe("planWithdrawToUsdt", () => {
  it("sells overweight CELO first", () => {
    // $100: USDT 30, XAUT0 $30, CELO $40 (overweight)
    const h = { USDT: 30_000000n, XAUT0: 7500n, CELO: celo("80") };
    const r = planWithdrawToUsdt({ holdings: h, prices, targets: balanced, usd: 50 });
    expect(r.sells.map((s) => s.asset)).toEqual(["CELO"]);
    expect(r.sells[0].usd).toBeCloseTo(20.20202, 4); // 20 / (1 - 1%)
    expect(r.transferUsdtRaw).toBeLessThanOrEqual(50_000000n);
    expect(r.transferUsdtRaw).toBeGreaterThan(49_999000n);
  });
  it("no sells when USDT covers", () => {
    const r = planWithdrawToUsdt({ holdings: drifted, prices, targets: balanced, usd: 10 });
    expect(r.sells).toEqual([]);
    expect(r.transferUsdtRaw).toBe(10_000000n);
  });
  it("amount > total sells everything and transfers all", () => {
    const r = planWithdrawToUsdt({ holdings: drifted, prices, targets: balanced, usd: 1000 });
    expect(r.sells.find((s) => s.asset === "XAUT0")!.amountIn).toBe(12500n);
    expect(r.sells.find((s) => s.asset === "CELO")!.amountIn).toBe(celo("60"));
    expect(r.transferUsdtRaw).toBe(99_200000n); // 20 USDT + (50 + 30) * 99%: haircut applies
  });
  it("floors XAUT0 at 6 dec and transfer is capped by the slippage haircut", () => {
    const r = planWithdrawToUsdt({ holdings: { USDT: 0n, XAUT0: 12500n }, prices, targets: balanced, usd: 10 });
    expect(r.sells[0].amountIn).toBe(2525n); // 10/0.99/4000 = 0.0025252.. -> 0.002525
    expect(r.transferUsdtRaw).toBe(9_999000n); // 2525 * 4000 * 99% < 10 USDT requested
  });
  it("never exceeds holdings", () => {
    const r = planWithdrawToUsdt({ holdings: drifted, prices, targets: balanced, usd: 60 });
    for (const s of r.sells) expect(s.amountIn).toBeLessThanOrEqual((drifted as Holdings)[s.asset]!);
    expect(r.transferUsdtRaw).toBeLessThanOrEqual(100_000000n);
  });
});

describe("clip edge cases", () => {
  it("remaining below minTrade after clip -> no_notional_left", () => {
    expect(planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, remainingNotionalUsd: 1.5 })).toEqual({ action: "skip", reason: "no_notional_left" });
  });
  it("tiny remaining never yields zero-amount orders", () => {
    const p = planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, remainingNotionalUsd: 1e-9, minTradeUsd: 0 });
    if (p.action === "trade") for (const o of p.orders) expect(o.amountIn).toBeGreaterThan(0n);
    else expect(p.reason).toBe("no_notional_left");
  });
  it("29.999999999999996 USD converts to 30 USDT raw", () => {
    const p = planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, targets: { USDT: 7000, XAUT0: 3000 }, prices });
    expect(p.action === "trade" && p.orders[0].amountIn).toBe(30_000000n);
  });
  it("rejects invalid prices", () => {
    expect(() => planRebalance({ ...base, holdings: { USDT: 100_000000n }, lastRebalanceAt: null, prices: { USDT: 1, XAUT0: 0, CELO: 0.5 } })).toThrow();
  });
});

describe("fundBuys edge cases", () => {
  const buys: Order[] = [
    { asset: "XAUT0", side: "buy", amountIn: 30_000000n, usd: 30 },
    { asset: "CELO", side: "buy", amountIn: 30_000000n, usd: 30 },
  ];
  it("0 USDT available -> no buys", () => expect(fundBuys(buys, 0n)).toEqual([]));
  it("drops scaled buys below minTradeUsd", () => {
    const uneven: Order[] = [
      { asset: "XAUT0", side: "buy", amountIn: 50_000000n, usd: 50 },
      { asset: "CELO", side: "buy", amountIn: 5_000000n, usd: 5 },
    ];
    const out = fundBuys(uneven, 22_000000n, 2); // celo scaled to 2.0 ... xaut 20
    expect(out.every((o) => o.usd >= 2 && o.amountIn > 0n)).toBe(true);
    expect(fundBuys(uneven, 11_000000n, 2).map((o) => o.asset)).toEqual(["XAUT0"]); // celo -> 1.0 dropped
  });
});

describe("kept CELO", () => {
  const raw = { USDT: 20_000000n, XAUT0: 7500n, CELO: celo("130") }; // 10 CELO kept + 120 investable ($60)
  it("planner never sells into the reserve", () => {
    const p = planRebalance({ ...base, holdings: investable(raw), lastRebalanceAt: ago(7200) });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    const sold = p.orders.filter((o) => o.asset === "CELO" && o.side === "sell").reduce((s, o) => s + o.amountIn, 0n);
    expect(sold).toBeGreaterThan(0n);
    expect(sold).toBeLessThanOrEqual(raw.CELO - 10n * 10n ** 18n);
  });
  it("withdraw never sells into the reserve", () => {
    const r = planWithdrawToUsdt({ holdings: investable(raw), prices, targets: balanced, usd: 1000 });
    const sold = r.sells.filter((o) => o.asset === "CELO").reduce((s, o) => s + o.amountIn, 0n);
    expect(sold).toBe(raw.CELO - 10n * 10n ** 18n);
  });
});

describe("v2 mix (USDT / gold / BTC / ETH, CELO sell-only)", () => {
  const p2 = { USDT: 1, XAUT0: 4000, WBTC: 100000, WETH: 3000, CELO: 0.06 };
  const v2 = { ...base, prices: p2 };
  it("sells CELO above the kept 10 into the mix", () => {
    const p = planRebalance({ ...v2, targets: PRESETS.balanced, holdings: investable({ USDT: 30_000000n, CELO: celo("141") }), lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.orders[0]).toMatchObject({ asset: "CELO", side: "sell", amountIn: celo("131") });
    expect(p.orders.some((o) => o.asset === "CELO" && o.side === "buy")).toBe(false);
  });
  it("ignores CELO dust under minTradeUsd", () => {
    const p = planRebalance({ ...v2, targets: PRESETS.balanced, holdings: investable({ USDT: 60_000000n, CELO: celo("12") }), lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action === "trade") expect(p.orders.some((o) => o.asset === "CELO")).toBe(false);
  });
  it("initial growth plan buys XAUT0, WBTC and WETH", () => {
    const p = planRebalance({ ...v2, targets: PRESETS.growth, holdings: { USDT: 100_000000n }, lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.orders.map((o) => [o.asset, o.side])).toEqual([["XAUT0", "buy"], ["WBTC", "buy"], ["WETH", "buy"]]);
    expect(p.orders.find((o) => o.asset === "WBTC")!.amountIn).toBe(30_000000n); // USDT raw in
  });
  it("sells WBTC at 8 decimals without rounding up past holdings", () => {
    // $100: all in 0.001 WBTC; growth wants 30% WBTC -> sell $70, capped at the 100000 sats held.
    const p = planRebalance({ ...v2, targets: PRESETS.growth, holdings: { WBTC: 100_000n }, lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    const sell = p.orders.find((o) => o.asset === "WBTC" && o.side === "sell")!;
    expect(sell.amountIn).toBe(70_000n);
    const all = planRebalance({ ...v2, targets: { USDT: 10000 }, holdings: { WBTC: 12_345n }, lastRebalanceAt: null, minTradeUsd: 1 });
    if (all.action === "trade") expect(all.orders[0].amountIn).toBeLessThanOrEqual(12_345n);
  });
});
