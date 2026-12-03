import { describe, expect, it } from "vitest";
import { maxUint256 } from "viem";
import { toApprovals, UNLIMITED } from "@/lib/chain/reads";

const ok = (result: bigint) => ({ status: "success" as const, result });

describe("toApprovals", () => {
  it("marks a max approval as unlimited", () => {
    expect(toApprovals(["USDT"], [ok(maxUint256)])).toEqual([{ asset: "USDT", raw: maxUint256.toString(), unlimited: true }]);
  });
  it("treats an amount just under the threshold as limited", () => {
    expect(toApprovals(["WBTC"], [ok(UNLIMITED - 1n)])![0].unlimited).toBe(false);
  });
  it("reports a cleared approval as raw 0", () => {
    expect(toApprovals(["CELO"], [ok(0n)])).toEqual([{ asset: "CELO", raw: "0", unlimited: false }]);
  });
  it("gives null when any read failed", () => {
    expect(toApprovals(["USDT", "XAUT0"], [ok(1n), { status: "failure" }])).toBeNull();
  });
});
