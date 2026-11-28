import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { keccak256 } from "viem";
import { isSessionValid, sessionKeyId, sizeByImpact } from "@/lib/chain/reads";

const P = "0x01" as const;
const twap = (a: bigint) => a; // 1:1 reference
// quote = a * (1 - impact)
const quoter = (impactBps: (a: bigint) => bigint, calls: bigint[] = []) => async (_: `0x${string}`, a: bigint) => {
  calls.push(a);
  return a - (a * impactBps(a)) / 10000n;
};

describe("sizeByImpact", () => {
  it("within limit first try", async () => {
    const r = await sizeByImpact(P, 1000n, twap, quoter(() => 10n));
    expect(r).toEqual({ amountIn: 1000n, quote: 999n, withinLimit: true });
  });
  it("within after 2 halvings", async () => {
    const r = await sizeByImpact(P, 4000n, twap, quoter((a) => (a > 1000n ? 100n : 10n)));
    expect(r.amountIn).toBe(1000n);
    expect(r.withinLimit).toBe(true);
  });
  it("still above after 3 halvings -> withinLimit false", async () => {
    const calls: bigint[] = [];
    const r = await sizeByImpact(P, 8000n, twap, quoter(() => 100n, calls));
    expect(r.amountIn).toBe(1000n);
    expect(calls.length).toBe(4);
    expect(r.withinLimit).toBe(false);
  });
  it("tiny amount never halves to 0", async () => {
    const r = await sizeByImpact(P, 1n, () => 100n, async () => 0n);
    expect(r.amountIn).toBe(1n);
    expect(r.withinLimit).toBe(false);
  });
});

describe("session key id", () => {
  const pk = "0x0123456789012345678901234567890123456789012345678901234567890123" as const;
  const pub = privateKeyToAccount(pk).publicKey;
  it("keccak256 of the 65-byte public key", () => {
    expect(pub.length).toBe(132);
    expect(sessionKeyId(pub)).toBe(keccak256(pub));
  });
  it("rejects non-65-byte keys and non-32-byte ids", async () => {
    expect(() => sessionKeyId("0x1234")).toThrow();
    await expect(isSessionValid("0x000000000000000000000000000000000000dEaD", "0x12")).rejects.toThrow();
  });
});
