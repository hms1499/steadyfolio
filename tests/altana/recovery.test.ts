import { afterEach, describe, expect, it, vi } from "vitest";
import { awaitingConfirmation } from "@/lib/altana/browser-setup";
import { resumeSetup, removeSetup, type SetupSnapshot } from "@/lib/altana/recovery";

const wallet = "0x1111111111111111111111111111111111111111";
const snapshot: SetupSnapshot = {
  wallet, guard: wallet, sessionAddress: wallet, sessionPublicKey: "0x04", expiry: 2_000_000_000,
  caps: [], preset: "balanced", maxNotionalPerDayUsdt: "50000000",
  missingApprovals: [], approvedTokens: [wallet], limitsMatch: true, grant: "absent", expired: false, v1ApprovedTokens: [],
};
function scenario(...states: SetupSnapshot[]) {
  return {
    read: vi.fn(async () => states.length > 1 ? states.shift()! : states[0]),
    grant: vi.fn(async () => {}), configure: vi.fn(async () => {}), activate: vi.fn(async () => {}),
    revoke: vi.fn(async () => {}), clear: vi.fn(async () => {}), finish: vi.fn(async () => {}),
  };
}
describe("recovering onboarding", () => {
  const fresh: SetupSnapshot = { ...snapshot, missingApprovals: [wallet], approvedTokens: [], limitsMatch: false };
  it("a fresh setup asks for two signatures: the grant, then one owner batch (approvals, limits, narrowing)", async () => {
    const d = scenario(fresh, { ...fresh, grant: "wildcard" }, { ...snapshot, grant: "valid" });
    await resumeSetup(d);
    expect(d.grant).toHaveBeenCalledOnce();
    expect(d.configure).toHaveBeenCalledOnce();
    expect(d.configure).toHaveBeenCalledWith({ ...fresh, grant: "wildcard" });
    expect(d.grant.mock.invocationCallOrder[0]).toBeLessThan(d.configure.mock.invocationCallOrder[0]);
    expect(d.activate).toHaveBeenCalledOnce();
  });
  it("resumes after a rejected grant without creating another key", async () => {
    const d = scenario(snapshot, { ...snapshot, grant: "valid" });
    await resumeSetup(d);
    expect(d.grant).toHaveBeenCalledOnce();
    expect(d.configure).not.toHaveBeenCalled();
    expect(d.activate).toHaveBeenCalledOnce();
  });
  it("a grant that landed during a timeout activates without any wallet prompt", async () => {
    const d = scenario({ ...snapshot, grant: "valid" });
    await resumeSetup(d);
    expect(d.grant).not.toHaveBeenCalled();
    expect(d.configure).not.toHaveBeenCalled();
    expect(d.activate).toHaveBeenCalledOnce();
  });
  it("a returning user with a wildcard grant signs only the owner batch, and waits if it is not visible yet", async () => {
    const d = scenario({ ...snapshot, grant: "wildcard" });
    await expect(resumeSetup(d)).rejects.toThrow(/confirm/);
    expect(d.grant).not.toHaveBeenCalled();
    expect(d.configure).toHaveBeenCalledOnce();
    expect(d.activate).not.toHaveBeenCalled();
  });
  it("waits when the owner batch's approvals are not visible yet", async () => {
    const d = scenario({ ...fresh, grant: "valid" });
    await expect(resumeSetup(d)).rejects.toThrow(/confirm/);
    expect(d.configure).toHaveBeenCalledOnce();
    expect(d.activate).not.toHaveBeenCalled();
  });
  it("clears guard v1 approvals in the same owner batch (Move)", async () => {
    const d = scenario({ ...snapshot, grant: "valid", v1ApprovedTokens: [wallet] }, { ...snapshot, grant: "valid" });
    await resumeSetup(d);
    expect(d.configure).toHaveBeenCalledOnce();
    expect(d.activate).toHaveBeenCalledOnce();
  });
  it("blocks an overprivileged grant before signing or activating", async () => {
    const d = scenario({ ...snapshot, grant: "mismatch" });
    await expect(resumeSetup(d)).rejects.toThrow();
    expect(d.activate).not.toHaveBeenCalled();
    expect(d.grant).not.toHaveBeenCalled();
    expect(d.configure).not.toHaveBeenCalled();
  });
  it("resumes cleanup after revoke even if the allowance transaction was cancelled", async () => {
    const d = scenario({ ...snapshot, grant: "mismatch" }, snapshot, { ...snapshot, approvedTokens: [] });
    await removeSetup(d);
    expect(d.revoke).toHaveBeenCalledOnce();
    expect(d.clear).toHaveBeenCalledWith(snapshot);
    expect(d.finish).toHaveBeenCalledOnce();
  });
  it("keeps cleanup open when a confirmed change is not visible yet", async () => {
    const d = scenario(snapshot);
    await expect(removeSetup(d)).rejects.toThrow();
    expect(d.finish).not.toHaveBeenCalled();
  });
});

describe("signed step reconciliation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retains an ambiguous grant after reload and unlocks removal when it appears on-chain", async () => {
    const storage = { getItem: () => "grant", removeItem: vi.fn() };
    vi.stubGlobal("localStorage", storage);
    expect(await awaitingConfirmation(snapshot)).toBe(true);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(await awaitingConfirmation({ ...snapshot, grant: "mismatch" })).toBe(false);
  });

  it("a signed narrow step stays pending until the wildcard is gone", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "narrow", removeItem: vi.fn() });
    expect(await awaitingConfirmation({ ...snapshot, grant: "wildcard" })).toBe(true);
    expect(await awaitingConfirmation({ ...snapshot, grant: "valid" })).toBe(false);
  });

  it("a signed owner batch stays pending until approvals, limits, narrowing and v1 clearing are all visible", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "configure", removeItem: vi.fn() });
    const done = { ...snapshot, grant: "valid" as const };
    expect(await awaitingConfirmation({ ...done, grant: "wildcard" })).toBe(true);
    expect(await awaitingConfirmation({ ...done, missingApprovals: [wallet] })).toBe(true);
    expect(await awaitingConfirmation({ ...done, limitsMatch: false })).toBe(true);
    expect(await awaitingConfirmation({ ...done, v1ApprovedTokens: [wallet] })).toBe(true);
    expect(await awaitingConfirmation(done)).toBe(false);
  });

  it("keeps a landed owner batch pending when a later read comes from an RPC node that lags behind", async () => {
    const store = new Map([["steadyfolio.signed." + snapshot.sessionAddress.toLowerCase(), "configure"]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => store.delete(k) });
    const done = { ...snapshot, grant: "valid" as const };
    expect(await awaitingConfirmation(done)).toBe(false);
    // A lagging snapshot still shows the wildcard: the page must keep waiting, not ask for "one more passkey step".
    expect(await awaitingConfirmation({ ...done, grant: "wildcard" })).toBe(true);
  });

  it("releases a pending owner signature only on an authoritative terminal relay failure", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "approve/0x1234", removeItem: vi.fn() });
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ result: { status: 100 } }))
      .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(Response.json({ result: { status: 500 } }));
    vi.stubGlobal("fetch", fetch);
    const incomplete = { ...snapshot, missingApprovals: [wallet] as SetupSnapshot["missingApprovals"] };
    expect(await awaitingConfirmation(incomplete)).toBe(true);
    expect(await awaitingConfirmation(incomplete)).toBe(true);
    expect(await awaitingConfirmation(incomplete)).toBe(false);
  });
});
