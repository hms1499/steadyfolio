import { describe, expect, it } from "vitest";
import { stopSteps } from "@/app/dashboard/stop";

const recorder = (failAt?: string) => {
  const log: string[] = [];
  const step = (name: string) => async () => { log.push(name); if (name === failAt) throw new Error(`${name} cancelled`); };
  return { log, d: { pause: step("pause"), revokeSession: step("revokeSession"), markRevoked: step("markRevoked"), clearApprovals: step("clearApprovals") } };
};

describe("stopSteps", () => {
  it("marks the portfolio revoked right after the session is revoked, before clearing approvals", async () => {
    const { log, d } = recorder();
    await stopSteps(d);
    expect(log).toEqual(["pause", "revokeSession", "markRevoked", "clearApprovals"]);
  });
  it("leaves the portfolio revoked when the approvals prompt is cancelled", async () => {
    const { log, d } = recorder("clearApprovals");
    await expect(stopSteps(d)).rejects.toThrow("clearApprovals cancelled");
    expect(log).toContain("markRevoked");
  });
  it("doesn't mark revoked when the session revoke is cancelled", async () => {
    const { log, d } = recorder("revokeSession");
    await expect(stopSteps(d)).rejects.toThrow();
    expect(log).toEqual(["pause", "revokeSession"]);
  });
  it("skips the steps it isn't given (no session key, Move keeps approvals for the next setup)", async () => {
    const { log, d } = recorder();
    await stopSteps({ pause: d.pause, markRevoked: d.markRevoked });
    expect(log).toEqual(["pause", "markRevoked"]);
  });
});
