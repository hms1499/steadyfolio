import { describe, expect, it } from "vitest";
import { depositOk, type HoldingsResponse } from "@/app/_components/data";
import { celoNeeds, toCeloFees } from "@/lib/rebalance/fees";

const CELO = (n: number) => (BigInt(n) * 10n ** 18n).toString();
const FEES = toCeloFees(celoNeeds(11n * 10n ** 18n)); // setup needs 26.4 CELO
const h = (totalUsd: number, celo: number, celoFees: HoldingsResponse["celoFees"] = FEES): HoldingsResponse =>
  ({ totalUsd, prices: {}, holdings: { USDT: "14000000", CELO: CELO(celo) }, celoFees });

describe("depositOk", () => {
  it("counts the portfolio value, not USDT alone (a v1 wallet holding gold can move)", () => {
    expect(depositOk(h(31, 141))).toEqual({ value: true, celo: true });
    expect(depositOk(h(29, 141))).toEqual({ value: false, celo: true });
  });
  it("needs the live setup amount: two registrations plus margin", () => {
    expect(depositOk(h(31, 26)).celo).toBe(false);
    expect(depositOk(h(31, 27)).celo).toBe(true);
  });
  it("stays closed while Altana's fee cannot be read", () => expect(depositOk(h(31, 141, null)).celo).toBe(false));
  it("is closed before the first read", () => expect(depositOk(null)).toEqual({ value: false, celo: false }));
});
