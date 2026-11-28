import { describe, expect, it } from "vitest";
import { encodePath } from "@/lib/chain/path";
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
