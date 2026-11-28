import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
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
    expect(r.sells[0].usd).toBeCloseTo(20, 6);
    expect(r.transferUsdtRaw).toBe(50_000000n);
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
    expect(r.transferUsdtRaw).toBe(100_000000n);
  });
  it("never exceeds holdings", () => {
    const r = planWithdrawToUsdt({ holdings: drifted, prices, targets: balanced, usd: 60 });
    for (const s of r.sells) expect(s.amountIn).toBeLessThanOrEqual(drifted[s.asset]!);
    expect(r.transferUsdtRaw).toBeLessThanOrEqual(100_000000n);
  });
});
