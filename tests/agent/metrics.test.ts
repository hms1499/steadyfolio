import { describe, expect, it } from "vitest";
import { tickMetrics } from "@/lib/agent/metrics";

describe("tick telemetry", () => {
  it("counts due, started and deferred portfolios and measures each dependency without logging arguments", async () => {
    let now = 0;
    const m = tickMetrics(() => now);
    const io = { read: async (input: string) => { expect(input).toBe("secret"); now += 7; return 42; } };
    expect(await m.timed("db", io.read)("secret")).toBe(42);
    const failing = m.timed("rpc", async () => { now += 5; throw new Error("secret"); });
    await expect(failing()).rejects.toThrow();
    await m.timed("relay", async () => { now += 3; })();
    m.started(2500);
    const summary = m.summary([{ portfolioId: "p1", outcome: "pending" }, { portfolioId: "p2", outcome: "skipped", detail: "time_budget" }]);
    expect(summary).toMatchObject({ eligible: 2, started: 1, skipped: 1, budgetDeferred: ["p2"], maxStartDelayMs: 2500,
      durationMs: 15, dbMs: 7, rpcMs: 5, relayMs: 3 });
    expect(JSON.stringify(summary)).not.toContain("secret");
  });
});
