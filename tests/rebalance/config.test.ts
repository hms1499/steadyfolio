import { describe, expect, it } from "vitest";
import { ASSETS, CELO_KEEP_FLOOR, GUARD_TOKENS, PRESETS, RULES, TOKENS, CELO_FEE_RESERVE } from "@/lib/config";

const sum = (t: Record<string, number | undefined>) => Object.values(t).reduce((a, b) => a! + (b ?? 0), 0);

describe("config", () => {
  it("presets sum to 10000, hold no CELO, every invested asset >= 10%", () => {
    for (const t of Object.values(PRESETS)) {
      expect(sum(t)).toBe(10000);
      expect(t.CELO).toBeUndefined();
      for (const a of ASSETS) expect(t[a]!).toBeGreaterThanOrEqual(1000);
    }
  });
  it("v2 preset weights (USDT / gold / BTC / ETH)", () => {
    expect(PRESETS).toEqual({
      defensive: { USDT: 6000, XAUT0: 2000, WBTC: 1000, WETH: 1000 },
      balanced: { USDT: 4000, XAUT0: 2500, WBTC: 2000, WETH: 1500 },
      growth: { USDT: 2500, XAUT0: 2500, WBTC: 3000, WETH: 2000 },
    });
  });
  it("asset lists: invested four, guard adds sell-only CELO", () => {
    expect(ASSETS).toEqual(["USDT", "XAUT0", "WBTC", "WETH"]);
    expect(GUARD_TOKENS).toEqual([...ASSETS, "CELO"]);
  });
  it("token facts and amounts", () => {
    expect(TOKENS.CELO.decimals).toBe(18);
    expect(TOKENS.XAUT0.decimals).toBe(6);
    expect(TOKENS.WBTC).toEqual({ address: "0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d", decimals: 8 });
    expect(TOKENS.WETH).toEqual({ address: "0xD221812de1BD094f35587EE8E174B07B6167D9Af", decimals: 18 });
    expect(CELO_KEEP_FLOOR).toBe(10n * 10n ** 18n);
    expect(CELO_FEE_RESERVE).toBe(10n ** 18n);
    expect(RULES.minPortfolioUsd).toBe(30);
  });
});
