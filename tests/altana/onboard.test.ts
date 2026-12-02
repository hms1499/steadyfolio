import { beforeEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { onboard } from "@/lib/altana/onboard";
import { REBALANCE_SELECTOR } from "@/lib/altana/session";

const W = "0x00000000000000000000000000000000000000a1";
const G = "0x00000000000000000000000000000000000000aa";
const acct = privateKeyToAccount("0x" + "11".repeat(32) as `0x${string}`);
const created = {
  sessionAddress: acct.address, sessionPublicKey: acct.publicKey, guard: G, expiry: 2_000_000_000,
  caps: [{ token: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", limit: "55000000", period: "day" }], maxNotionalPerDayUsdt: "50000000",
};

function deps(activate: { status: number; json: Record<string, unknown> }[], execStatus = "CONFIRMED") {
  const order: string[] = [];
  const api = vi.fn(async (url: string) => {
    order.push(url);
    return url === "/api/session-key" ? { status: 200, json: created } : activate.shift()!;
  });
  const execute = vi.fn(async () => { order.push("execute"); return { status: execStatus }; });
  const grant = vi.fn(async () => { order.push("grant"); });
  return { order, api, execute, grant, d: { wallet: W as `0x${string}`, preset: "balanced" as const, api, execute, grant, step: () => {}, sleep: async () => {} } };
}

describe("onboard", () => {
  beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_ATTRIBUTION_CODE", "celo_400e6a5862d6"); });
  it("key → approve+setLimits → grant (guard rebalanceSwap only) → activate", async () => {
    const t = deps([{ status: 200, json: { portfolioId: "p1" } }]);
    expect(await onboard(t.d)).toEqual({ portfolioId: "p1" });
    expect(t.order).toEqual(["/api/session-key", "execute", "grant", "execute", "/api/session-key/activate"]);
    const g = (t.grant.mock.calls[0] as unknown as [{ permissions: { calls: { to: string; signature: string }[] } }])[0];
    expect(g.permissions.calls).toEqual([{ to: G, signature: REBALANCE_SELECTOR }]);
    expect((t.execute.mock.calls[0] as unknown as [unknown[]])[0]).toHaveLength(6); // 5 approves (GUARD_TOKENS) + setLimits
    const narrow = (t.execute.mock.calls[1] as unknown as [{ to: string }[]])[0];
    expect(narrow.map((c) => c.to)).toEqual([W]); // self-call removing the SDK-added Orchestrator wildcard
  });
  it("stops before activating when the narrowing batch fails", async () => {
    const t = deps([{ status: 200, json: { portfolioId: "p1" } }]);
    t.execute.mockResolvedValueOnce({ status: "CONFIRMED" }).mockResolvedValueOnce({ status: "FAILED" });
    await expect(onboard(t.d)).rejects.toThrow(/failed/);
    expect(t.api).not.toHaveBeenCalledWith("/api/session-key/activate", expect.anything());
  });
  it("retries activate while the grant is not visible on-chain yet", async () => {
    const lag = { status: 409, json: { error: "session not granted on-chain" } };
    const t = deps([lag, lag, { status: 200, json: { portfolioId: "p2" } }]);
    expect(await onboard(t.d)).toEqual({ portfolioId: "p2" });
  });
  it("stops before granting when the approval batch fails", async () => {
    const t = deps([], "FAILED");
    await expect(onboard(t.d)).rejects.toThrow(/failed/);
    expect(t.grant).not.toHaveBeenCalled();
  });
  it("without a preset it renews the session (activate gets no preset)", async () => {
    const t = deps([{ status: 200, json: { portfolioId: "p1" } }]);
    await onboard({ ...t.d, preset: undefined });
    expect(t.api.mock.calls.at(-1)).toEqual(["/api/session-key/activate", { wallet: W, sessionAddress: acct.address }]);
  });
  it("retries activate while the narrowed session is not visible yet", async () => {
    const lag = { status: 409, json: { error: "session not narrowed on-chain" } };
    const t = deps([lag, { status: 200, json: { portfolioId: "p3" } }]);
    expect(await onboard(t.d)).toEqual({ portfolioId: "p3" });
  });
  it("does not retry other activate errors", async () => {
    const t = deps([{ status: 409, json: { error: "portfolio already exists" } }]);
    await expect(onboard(t.d)).rejects.toThrow(/portfolio already exists/);
  });
});
