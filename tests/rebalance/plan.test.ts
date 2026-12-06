import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { investable, valuesUsd, type Holdings, type Prices } from "@/lib/rebalance/weights";
import { CELO_KEEP_FLOOR, GUARD_MIN_NOTIONAL_USDT, PRESETS, RULES } from "@/lib/config";
import { gapOrders, planRebalance, fundBuys, planWithdrawToUsdt, type Order, type Sellable } from "@/lib/rebalance/plan";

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

describe("gapOrders", () => {
  it("is the planner's diff before the minimum, the daily limit and sizing: what each holding needs, largest first", () => {
    // $100: $20 USDT, $50 gold, $30 CELO against 40/30/30.
    expect(gapOrders(drifted, prices, balanced).map((o) => [o.asset, o.side, Math.round(o.usd * 100) / 100])).toEqual([["XAUT0", "sell", 20]]);
    const many = gapOrders({ USDT: 70_000000n, XAUT0: 2500n, CELO: celo("40") }, prices, balanced); // $70 / $10 / $20
    expect(many.map((o) => [o.asset, o.side, Math.round(o.usd)])).toEqual([["XAUT0", "buy", 20], ["CELO", "buy", 10]]);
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

// Sellable at the TWAP value for every held risk asset (quote = value in USDT raw).
const atQuote = (h: Holdings, p: Prices): Sellable => Object.fromEntries(Object.entries(valuesUsd(h, p))
  .filter(([a]) => a !== "USDT" && (h[a as keyof Holdings] ?? 0n) > 0n)
  .map(([a, v]) => [a, { amountIn: h[a as keyof Holdings]!, quote: BigInt(Math.round(v! * 1e6)) }]));
const wd = (h: Holdings, usd: number | "max", o: Partial<Parameters<typeof planWithdrawToUsdt>[0]> = {}) =>
  planWithdrawToUsdt({ holdings: h, prices, targets: balanced, usd, sellable: atQuote(h, prices), remainingNotionalUsd: 1000, swapsLeft: 24, ...o });

// Wallet 0x45a0…a686 as measured on mainnet 2026-12-04 02:23 UTC (spec 2026-12-04-withdraw-max-design.md).
const wallet = { USDT: 17_304958n, XAUT0: 2163n, WBTC: 12968n, WETH: 3514556732750712n, CELO: 4543655491126390229n };
const wPrices = { USDT: 1, XAUT0: 3718.5495, WBTC: 52926.35, WETH: 1603.4834, CELO: 0.0553238 };
const wSell: Sellable = { XAUT0: { amountIn: 2163n, quote: 8_011000n }, WETH: { amountIn: 3514556732750712n, quote: 5_633000n },
  WBTC: "price_gap", CELO: { amountIn: 4543655491126390229n, quote: 251000n } };
const wBase = { holdings: wallet, prices: wPrices, targets: PRESETS.balanced, sellable: wSell, remainingNotionalUsd: 20.467268, swapsLeft: 24 };

describe("planWithdrawToUsdt", () => {
  it("sells overweight CELO first", () => {
    // $100: USDT 30, XAUT0 $30, CELO $40 (overweight)
    const h = { USDT: 30_000000n, XAUT0: 7500n, CELO: celo("80") };
    const r = wd(h, 50);
    expect(r.sells.map((s) => s.asset)).toEqual(["CELO"]);
    expect(r.sells[0].usd).toBeCloseTo(20.20202, 4); // 20 / (1 - 1%)
    expect(r.transferUsdtRaw).toBeLessThanOrEqual(50_000000n);
    expect(r.transferUsdtRaw).toBeGreaterThan(49_999000n);
  });
  it("USDT covers it: no sells", () => {
    const r = wd(drifted, 10);
    expect(r.sells).toEqual([]);
    expect(r.transferUsdtRaw).toBe(10_000000n);
  });
  it("no limits in the way: max is everything sellable", () => {
    const r = wd(drifted, "max");
    expect(r.maxUsd).toBeCloseTo(20 + 80 * 0.99, 6);
    expect(r.sells.find((s) => s.asset === "XAUT0")!.amountIn).toBe(12500n);
    expect(r.sells.find((s) => s.asset === "CELO")!.amountIn).toBe(celo("60"));
    expect(r.transferUsdtRaw).toBe(99_200000n);
    expect(r.waiting).toEqual([]);
  });
  it("rounds a partial sell up so the request is covered after the haircut", () => {
    const r = wd({ USDT: 0n, XAUT0: 12500n }, 10);
    expect(r.sells[0].amountIn).toBe(2526n); // 10/0.99/4000 = 0.0025252.. -> 0.002526
    expect(r.transferUsdtRaw).toBe(10_000000n);
  });
  it("never exceeds holdings", () => {
    const r = wd(drifted, 60);
    for (const s of r.sells) expect(s.amountIn).toBeLessThanOrEqual((drifted as Holdings)[s.asset]!);
    expect(r.transferUsdtRaw).toBeLessThanOrEqual(100_000000n);
  });
  it("measured wallet: max $30.81, WBTC and CELO wait", () => {
    const r = planWithdrawToUsdt({ ...wBase, usd: "max" });
    expect(r.maxUsd).toBeCloseTo(30.8125, 3);
    expect(r.sells.map((s) => s.asset).sort()).toEqual(["WETH", "XAUT0"]);
    const wbtc = r.waiting.find((w) => w.asset === "WBTC")!, cel = r.waiting.find((w) => w.asset === "CELO")!;
    expect(wbtc.reason).toBe("price_gap");
    expect(wbtc.usd).toBeCloseTo(6.86, 2);
    expect(cel.reason).toBe("below_guard_min");
    expect(cel.usd).toBeCloseTo(0.25, 2);
  });
  it("every sell clears the guard minimum", () => {
    for (const usd of [18, 20, 25, "max"] as const)
      for (const s of planWithdrawToUsdt({ ...wBase, usd }).sells) expect(s.minOut).toBeGreaterThanOrEqual(GUARD_MIN_NOTIONAL_USDT);
  });
  it("raises a small sell to the guard minimum", () => {
    const r = planWithdrawToUsdt({ ...wBase, usd: 18 });
    expect(r.sells).toHaveLength(1);
    expect(r.sells[0].minOut).toBeGreaterThanOrEqual(1_000_000n);
    expect(r.transferUsdtRaw).toBe(18_000000n);
  });
  it("cuts the last sell at the allowance, Σ quote never exceeds remaining × 0.99", () => {
    const r = wd(drifted, "max", { remainingNotionalUsd: 30 });
    const quotes = r.sells.reduce((s, o) => s + (o.minOut * 10000n) / 9900n, 0n);
    expect(quotes).toBeLessThanOrEqual(29_700000n);
    expect(r.waiting.some((w) => w.reason === "daily_limit")).toBe(true);
    expect(r.maxUsd).toBeCloseTo(20 + 29.7 * 0.99, 4);
  });
  it("no swaps left: one no_swaps line for all assets", () => {
    const r = wd(drifted, "max", { swapsLeft: 0 });
    expect(r.waiting).toEqual([{ usd: 80, reason: "no_swaps" }]);
  });
  it("allowance cuts several assets: one daily_limit line with the summed value", () => {
    const r = wd(drifted, "max", { remainingNotionalUsd: 30 });
    const lines = r.waiting.filter((w) => w.reason === "daily_limit");
    expect(lines).toHaveLength(1);
    expect(lines[0].asset).toBeUndefined();
    expect(lines[0].usd).toBeCloseTo(80 - 29.7, 6);
  });
  it("one swap left: the rest waits as no_swaps", () => {
    const r = wd(drifted, "max", { swapsLeft: 1 });
    expect(r.sells).toHaveLength(1);
    expect(r.waiting).toEqual([expect.objectContaining({ reason: "no_swaps" })]);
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
    const p = planRebalance({ ...base, holdings: investable(raw, CELO_KEEP_FLOOR), lastRebalanceAt: ago(7200) });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    const sold = p.orders.filter((o) => o.asset === "CELO" && o.side === "sell").reduce((s, o) => s + o.amountIn, 0n);
    expect(sold).toBeGreaterThan(0n);
    expect(sold).toBeLessThanOrEqual(raw.CELO - 10n * 10n ** 18n);
  });
  it("withdraw never sells into the reserve", () => {
    const r = wd(investable(raw, CELO_KEEP_FLOOR), "max");
    const sold = r.sells.filter((o) => o.asset === "CELO").reduce((s, o) => s + o.amountIn, 0n);
    expect(sold).toBe(raw.CELO - 10n * 10n ** 18n);
  });
});

describe("v2 mix (USDT / gold / BTC / ETH, CELO sell-only)", () => {
  const p2 = { USDT: 1, XAUT0: 4000, WBTC: 100000, WETH: 3000, CELO: 0.06 };
  const v2 = { ...base, prices: p2 };
  it("sells CELO above the kept 10 into the mix", () => {
    const p = planRebalance({ ...v2, targets: PRESETS.balanced, holdings: investable({ USDT: 30_000000n, CELO: celo("141") }, CELO_KEEP_FLOOR), lastRebalanceAt: null });
    expect(p.action).toBe("trade");
    if (p.action !== "trade") return;
    expect(p.orders[0]).toMatchObject({ asset: "CELO", side: "sell", amountIn: celo("131") });
    expect(p.orders.some((o) => o.asset === "CELO" && o.side === "buy")).toBe(false);
  });
  it("ignores CELO dust under minTradeUsd", () => {
    const p = planRebalance({ ...v2, targets: PRESETS.balanced, holdings: investable({ USDT: 60_000000n, CELO: celo("12") }, CELO_KEEP_FLOOR), lastRebalanceAt: null });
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

describe("small wallets reach their target", () => {
  const px = { USDT: 1, XAUT0: 4000, WBTC: 90000, WETH: 3000, CELO: 0.3 };
  const DECIMALS = { XAUT0: 6, WBTC: 8, WETH: 18, CELO: 18 } as const;
  // One trade a day (the first run spends the whole daily cap), 0.3% lost to pool fees on every swap.
  function run(total: number, targets: typeof PRESETS.balanced) {
    const h: Record<string, bigint> = { USDT: BigInt(total * 1e6) };
    let last: Date | null = null;
    let p: ReturnType<typeof planRebalance> = { action: "skip", reason: "in_band" };
    for (let day = 0; day < 5; day++) {
      const at = new Date(now.getTime() + day * 86400_000);
      const usd = (Object.keys(h) as (keyof typeof px)[]).reduce((s, k) => s + (Number(h[k]) / 10 ** (k === "USDT" ? 6 : DECIMALS[k])) * px[k], 0);
      p = planRebalance({ holdings: h, prices: px, targets, lastRebalanceAt: last, now: at, remainingNotionalUsd: (usd * RULES.capShareBps) / 10000, minTradeUsd: 2 });
      if (p.action === "skip") break;
      for (const o of p.orders) {
        if (o.side !== "buy") throw new Error("all-USDT start never sells");
        h.USDT -= o.amountIn;
        h[o.asset] = (h[o.asset] ?? 0n) + BigInt(Math.floor(((o.usd * 0.997) / px[o.asset]) * 10 ** DECIMALS[o.asset]));
      }
      last = at;
    }
    return p;
  }
  for (const total of [30, 50, 100])
    for (const id of ["defensive", "balanced", "growth"] as const)
      it(`$${total} ${id} ends in band, not stuck`, () => expect(run(total, PRESETS[id])).toEqual({ action: "skip", reason: "in_band" }));

  it("the daily cap fills the largest gaps first and leaves one tradable remainder", () => {
    const p = planRebalance({ ...base, prices: px, targets: PRESETS.balanced, holdings: { USDT: 50_000000n }, lastRebalanceAt: null, remainingNotionalUsd: 25 });
    expect(p.action === "trade" && p.orders.map((o) => [o.asset, +o.usd.toFixed(2)])).toEqual([["XAUT0", 12.5], ["WBTC", 10], ["WETH", 2.5]]);
  });
  it("sells take the cap before buys", () => {
    // drifted: sell $26 XAUT0, buy $14 CELO; a $10 cap goes to the sell
    const p = planRebalance({ ...base, holdings: { USDT: 20_000000n, XAUT0: 12500n, CELO: celo("20") }, lastRebalanceAt: ago(7200), remainingNotionalUsd: 10 });
    expect(p.action === "trade" && p.orders.map((o) => [o.asset, o.side, +o.usd.toFixed(2)])).toEqual([["XAUT0", "sell", 10]]);
  });
  it("a running wallet keeps trading under $30 down to the running floor", () => {
    const h = { USDT: 5_000000n, XAUT0: 6000n }; // $29, all but 5 USDT in gold
    expect(planRebalance({ ...base, holdings: h, lastRebalanceAt: ago(7200) }).action).toBe("trade");
    expect(planRebalance({ ...base, holdings: { USDT: 1_000000n, XAUT0: 4500n }, lastRebalanceAt: ago(7200) })).toEqual({ action: "skip", reason: "below_minimum" }); // $19
  });
});
