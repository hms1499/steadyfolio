import type { TickReport } from "./tick";

type Dependency = "db" | "rpc" | "relay";

/** Dependency times sum individual operations across concurrent wallets; duration is wall time. */
export function tickMetrics(clock = () => performance.now()) {
  const start = clock();
  const elapsed = { db: 0, rpc: 0, relay: 0 };
  let started = 0;
  let maxStartDelayMs = 0;

  function timed<A extends unknown[], R>(group: Dependency, operation: (...args: A) => Promise<R>) {
    return async (...args: A): Promise<R> => {
      const before = clock();
      try {
        return await operation(...args);
      } finally {
        elapsed[group] += clock() - before;
      }
    };
  }

  return {
    timed,
    // Repositories and RPC readers expose only async functions closed over their clients.
    timedMethods<T extends Record<string, (...args: never[]) => Promise<unknown>>>(group: Dependency, methods: T): T {
      return Object.fromEntries(Object.entries(methods).map(([name, fn]) => [name, timed(group, fn)])) as T;
    },
    started(delayMs: number) {
      started++;
      maxStartDelayMs = Math.max(maxStartDelayMs, delayMs);
    },
    summary(report: TickReport) {
      return {
        eligible: report.length, started, skipped: report.filter(r => r.outcome === "skipped").length,
        budgetDeferred: report.filter(r => r.detail === "time_budget").map(r => r.portfolioId),
        maxStartDelayMs, durationMs: Math.round(clock() - start),
        dbMs: Math.round(elapsed.db), rpcMs: Math.round(elapsed.rpc), relayMs: Math.round(elapsed.relay),
      };
    },
  };
}
