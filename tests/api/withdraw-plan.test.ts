import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueAuthCookie } from "@/lib/auth";
import { PRESETS } from "@/lib/config";
import { freshDb } from "./pglite";

const state = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock("@/lib/db/client", () => ({ getRepo: () => state.repo }));
vi.mock("@/lib/chain/reads", async (orig) => ({
  ...(await orig<typeof import("@/lib/chain/reads")>()),
  // $100 investable: 40 USDT, $30 gold, $30 CELO + the 1 CELO fee reserve.
  readHoldings: vi.fn(async () => ({ USDT: 40_000_000n, XAUT0: 10_000n, CELO: 61n * 10n ** 18n })),
  readTwapPrices: vi.fn(async () => ({ USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 })),
  readGuardLimits: vi.fn(async () => ({ remainingNotionalUsd: 50, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 50, maxSwaps: 24 })),
  sizeByImpact: vi.fn(async (_p: string, amountIn: bigint, twapOut: (a: bigint) => bigint) => ({ amountIn, quote: twapOut(amountIn), withinLimit: true })),
}));

const { readGuardLimits, sizeByImpact } = await import("@/lib/chain/reads");
const route = await import("@/app/api/withdraw-plan/route");
const W = "0x1111111111111111111111111111111111111111" as const;
const GUARD = "0x00000000000000000000000000000000000000aa";

beforeEach(async () => {
  const { repo } = await freshDb();
  state.repo = repo;
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("GUARD_ADDRESS", GUARD);
  await repo.createPortfolio(await repo.ensureUser(W), "balanced", PRESETS.balanced);
});
afterEach(() => vi.unstubAllEnvs());

const post = (body: unknown, auth = true) => route.POST(new Request("http://x/api/withdraw-plan", {
  method: "POST", headers: auth ? { cookie: issueAuthCookie(W).split(";")[0] } : {}, body: JSON.stringify(body),
}));

describe("POST /api/withdraw-plan", () => {
  it("401 without auth, 400 on a bad amount", async () => {
    expect((await post({ usd: 10 }, false)).status).toBe(401);
    expect((await post({ usd: -1 })).status).toBe(400);
    expect((await post({ usd: "10" })).status).toBe(400);
  });

  it("USDT on hand covers it: no sells, transfer the amount", async () => {
    const b = await (await post({ usd: 25 })).json();
    expect(b.sells).toEqual([]);
    expect(b.transferUsdtRaw).toBe("25000000");
    expect(b.guard).toBe(GUARD);
  });

  it("sells risk assets and never transfers more than held USDT + Σ minOut", async () => {
    const res = await post({ usd: 70 });
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.sells.length).toBeGreaterThan(0);
    const minOut = b.sells.reduce((s: bigint, c: { minOut: string }) => s + BigInt(c.minOut), 0n);
    expect(BigInt(b.transferUsdtRaw)).toBeLessThanOrEqual(40_000_000n + minOut);
    expect(BigInt(b.transferUsdtRaw)).toBeGreaterThan(65_000_000n);
  });

  it("409 when a sell would have to shrink for price impact", async () => {
    vi.mocked(sizeByImpact).mockImplementationOnce(async (_p, a) => ({ amountIn: a / 2n, quote: 1n, withinLimit: true }));
    const res = await post({ usd: 70 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("too_large");
  });

  it("409 when the sells exceed today's guard notional", async () => {
    vi.mocked(readGuardLimits).mockResolvedValueOnce({ remainingNotionalUsd: 5, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 5, maxSwaps: 24 });
    const res = await post({ usd: 70 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("daily_limit");
  });
});
