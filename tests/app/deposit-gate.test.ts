import { describe, expect, it } from "vitest";
import { depositOk } from "@/app/_components/data";

const CELO = (n: number) => (BigInt(n) * 10n ** 18n).toString();
const h = (totalUsd: number, celo: number) => ({ totalUsd, prices: {}, holdings: { USDT: "14000000", CELO: CELO(celo) } });

describe("depositOk", () => {
  it("counts the portfolio value, not USDT alone (a v1 wallet holding gold can move)", () => {
    expect(depositOk(h(31, 141))).toEqual({ value: true, celo: true });
    expect(depositOk(h(29, 141))).toEqual({ value: false, celo: true });
  });
  it("still needs 19 CELO for the two registration fees", () => {
    expect(depositOk(h(31, 18)).celo).toBe(false);
  });
  it("is closed before the first read", () => expect(depositOk(null)).toEqual({ value: false, celo: false }));
});
