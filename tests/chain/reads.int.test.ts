import { describe, expect, it } from "vitest";
import { encodePath } from "@/lib/chain/path";
import { quoteExactInput, readGuardLimits, readHoldings, readTwapPrices, sizeByImpact } from "@/lib/chain/reads";
import { ROUTES } from "@/lib/config";

const POOL_XAU = "0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9"; // XAUt0/USDT 3000 pool
const sellXau = encodePath(ROUTES.XAUT0.sell.tokens, ROUTES.XAUT0.sell.fees);
const buyXau = encodePath(ROUTES.XAUT0.buy.tokens, ROUTES.XAUT0.buy.fees);

describe.skipIf(!process.env.CELO_RPC_URL)("chain reads (mainnet)", () => {
  it("TWAP XAUT0 within 2% of the quote for 1 XAUt0", async () => {
    const p = await readTwapPrices();
    const q = Number(await quoteExactInput(sellXau, 10n ** 6n)) / 1e6;
    console.log("TWAP", p, "quote 1 XAUt0 =", q);
    expect(Math.abs(p.XAUT0! - q) / q).toBeLessThan(0.02);
  });
  it("holdings of the XAUt0/USDT pool are non-zero", async () => {
    const h = await readHoldings(POOL_XAU);
    console.log("pool holdings", h);
    expect(h.XAUT0! > 0n && h.USDT! > 0n).toBe(true);
  });
  it("quote 1 USDT -> XAUt0 > 0", async () => {
    expect(await quoteExactInput(buyXau, 10n ** 6n)).toBeGreaterThan(0n);
  });
  it.skipIf(!process.env.GUARD_ADDRESS)("fresh address has no limits", async () => {
    const l = await readGuardLimits("0x000000000000000000000000000000000000dEaD");
    expect(l.limitsSet).toBe(false);
  });
  it("sizeByImpact halves a huge amount", async () => {
    const p = await readTwapPrices();
    const big = 10n ** 6n * 100000n; // 100k USDT
    const twapOut = (a: bigint) => BigInt(Math.floor((Number(a) / p.XAUT0!)));
    const r = await sizeByImpact(buyXau, big, twapOut);
    console.log("sized", big, "->", r);
    expect(r.amountIn).toBeLessThan(big);
    expect(typeof r.withinLimit).toBe("boolean");
  });
});
