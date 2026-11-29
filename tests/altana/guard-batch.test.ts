import { describe, expect, it } from "vitest";
import { encodePath } from "@/lib/chain/path";
import { ROUTES } from "@/lib/config";
import { planGuardBatch } from "../../scripts/verify/guard-batch";

const path = (r: { tokens: `0x${string}`[]; fees: number[] }) => encodePath(r.tokens, r.fees);
const sell = path(ROUTES.XAUT0.sell);
const buy = path(ROUTES.CELO.buy);
const args = { sellAmount: 300n, prices: { USDT: 1, XAUT0: 3750, CELO: 0.06 }, deadline: 2000n };
const size = async (p: `0x${string}`, amountIn: bigint) => ({
  amountIn, quote: p === sell ? 1_125_000n : 18n * 10n ** 18n, withinLimit: true,
});

describe("team wallet guard batch", () => {
  it("sells the specified gold and buys CELO from guaranteed USDT proceeds", async () => {
    const calls = await planGuardBatch({ ...args, sizeByImpact: size });
    expect(calls).toEqual([
      { path: sell, amountIn: 300n, minOut: 1_113_750n, deadline: 2000n },
      { path: buy, amountIn: 1_080_000n, minOut: 17_820_000_000_000_000_000n, deadline: 2000n },
    ]);
  });
  it("rejects a sell that would rely on the wallet's USDT to fund the buy", async () => {
    await expect(planGuardBatch({ ...args, sizeByImpact: async (p, a) => ({ ...await size(p, a), quote: 1_085_000n }) })).rejects.toThrow(/proceeds/);
  });
  it("stops if impact sizing changes the approved input", async () => {
    await expect(planGuardBatch({ ...args, sizeByImpact: async (p, a) => ({ ...await size(p, a), amountIn: a / 2n }) })).rejects.toThrow();
  });
});
