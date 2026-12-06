import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { celoNeeds, celoText, fromCeloFees, keepOf, toCeloFees } from "@/lib/rebalance/fees";

const C = (n: string) => parseUnits(n, 18);

describe("celoNeeds", () => {
  it("derives every amount from an 11 CELO fee", () =>
    expect(celoNeeds(C("11"))).toEqual({ feeWei: C("11"), setupFeeWei: C("22"), renewWei: C("13.2"), setupWei: C("26.4"), keepWei: C("17") }));
  it("keeps the 10 CELO floor when the fee is small", () => expect(celoNeeds(C("5"))!.keepWei).toBe(C("10")));
  it("rounds the reserve up to whole CELO", () => expect(celoNeeds(C("11.04"))!.keepWei).toBe(C("17"))); // 13.248 × 1.25 = 16.56
  it("passes an unknown fee through", () => expect(celoNeeds(null)).toBeNull());
});

describe("keepOf", () => {
  it("keeps all CELO when the fee is unknown, else the reserve", () => {
    expect(keepOf(null, C("40"))).toBe(C("40"));
    expect(keepOf(celoNeeds(C("11")), C("40"))).toBe(C("17"));
  });
});

describe("CeloFees JSON", () => {
  it("round-trips through decimal strings", () => expect(fromCeloFees(toCeloFees(celoNeeds(C("11"))))).toEqual(celoNeeds(C("11"))));
  it("maps null and missing to null", () => { expect(toCeloFees(null)).toBeNull(); expect(fromCeloFees(undefined)).toBeNull(); });
});

describe("celoText", () => {
  it("shows one decimal rounded up", () => { expect(celoText(C("12.31"))).toBe("12.4"); expect(celoText(C("26.4"))).toBe("26.4"); });
});
