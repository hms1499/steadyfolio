import { describe, expect, it } from "vitest";
import { dueAt } from "@/lib/agent/due";

const at = (hm: string) => new Date(`2026-12-01T${hm}:00Z`);
const p = (x: Partial<Parameters<typeof dueAt>[0]> = {}) => ({ createdAt: at("09:00"), nextAttemptAt: null, lastRebalanceAt: null, lastCheckedAt: null, ...x });

describe("dueAt", () => {
  it("is the creation time for a portfolio never checked", () => {
    expect(dueAt(p())).toBe(at("09:00").getTime());
  });
  it("is 15 minutes after the last check", () => {
    expect(dueAt(p({ lastCheckedAt: at("10:00") }))).toBe(at("10:15").getTime());
  });
  it("waits out the 1 h cooldown after a rebalance", () => {
    expect(dueAt(p({ lastRebalanceAt: at("10:00"), lastCheckedAt: at("10:05") }))).toBe(at("11:00").getTime());
  });
  it("waits for a retry backoff", () => {
    expect(dueAt(p({ nextAttemptAt: at("12:00"), lastRebalanceAt: at("10:00"), lastCheckedAt: at("10:05") }))).toBe(at("12:00").getTime());
  });
});
