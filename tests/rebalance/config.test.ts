import { describe, expect, it } from "vitest";
import { ASSETS, PRESETS, assetsFor, presetsFor, TOKENS, CELO_FEE_RESERVE } from "@/lib/config";

const sum = (t: Record<string, number | undefined>) => Object.values(t).reduce((a, b) => a! + (b ?? 0), 0);

describe("config", () => {
  it("3-asset presets sum to 10000, CELO <= 3000, every asset >= 1000", () => {
    for (const t of Object.values(PRESETS)) {
      expect(sum(t)).toBe(10000);
      expect(t.CELO!).toBeLessThanOrEqual(3000);
      for (const a of ASSETS) expect(t[a]!).toBeGreaterThanOrEqual(1000);
    }
  });
  it("2-asset mode excludes CELO and matches fallback", () => {
    expect(assetsFor(2)).toEqual(["USDT", "XAUT0"]);
    const p = presetsFor(2);
    expect(p).toEqual({
      defensive: { USDT: 7000, XAUT0: 3000 },
      balanced: { USDT: 5000, XAUT0: 5000 },
      growth: { USDT: 4000, XAUT0: 6000 },
    });
    for (const t of Object.values(p)) expect(sum(t)).toBe(10000);
  });
  it("token facts", () => {
    expect(TOKENS.CELO.decimals).toBe(18);
    expect(TOKENS.XAUT0.decimals).toBe(6);
    expect(CELO_FEE_RESERVE).toBe(10n ** 18n);
  });
});
