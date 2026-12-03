import { describe, expect, it } from "vitest";
import { encodePath, pathAsset } from "@/lib/chain/path";
import { TOKENS } from "@/lib/config";

describe("encodePath", () => {
  it("packs token | fee | token | fee | token", () => {
    const { USDT, USDC, CELO } = TOKENS;
    const hex = (a: string) => a.slice(2).toLowerCase();
    const expected = `0x${hex(USDT.address)}000064${hex(USDC.address)}000064${hex(CELO.address)}`;
    expect(encodePath([USDT.address, USDC.address, CELO.address], [100, 100])).toBe(expected);
  });
  it("throws on mismatched lengths", () => {
    expect(() => encodePath([TOKENS.USDT.address, TOKENS.CELO.address], [100, 100])).toThrow();
  });
});

describe("pathAsset", () => {
  it("names the token a path sells", () => {
    expect(pathAsset(encodePath([TOKENS.XAUT0.address, TOKENS.USDT.address], [500]))).toBe("XAUT0");
  });
  it("is null for an unknown first token", () => {
    expect(pathAsset(encodePath(["0x000000000000000000000000000000000000dEaD", TOKENS.USDT.address], [500]))).toBeNull();
  });
});
