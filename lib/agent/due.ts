import { RULES } from "@/lib/config";

export const CHECK_MS = 15 * 60_000;

/** When the tick next looks at a portfolio: after creation, any retry backoff, the rebalance cooldown and 15 min after its last check. */
export function dueAt(p: { createdAt: Date; nextAttemptAt: Date | null; lastRebalanceAt: Date | null; lastCheckedAt: Date | null }): number {
  return Math.max(p.createdAt.getTime(), p.nextAttemptAt?.getTime() ?? 0,
    p.lastRebalanceAt ? p.lastRebalanceAt.getTime() + RULES.cooldownSec * 1000 : 0,
    p.lastCheckedAt ? p.lastCheckedAt.getTime() + CHECK_MS : 0);
}
