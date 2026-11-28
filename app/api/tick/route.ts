import { timingSafeEqual } from "node:crypto";
import { runTick } from "@/lib/agent/tick";
import { executeOrders, simulateCalls } from "@/lib/altana/server";
import { readGuardLimits, readHoldings, readTwapPrices, sizeByImpact } from "@/lib/chain/reads";
import { RULES } from "@/lib/config";
import { getRepo } from "@/lib/db/client";

export const maxDuration = 300;

const PENDING_SESSION_TTL_MS = 24 * 3600 * 1000;

export async function POST(req: Request) {
  const secret = process.env.TICK_SECRET;
  if (!secret) return Response.json({ error: "server misconfigured" }, { status: 500 });
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return Response.json({ error: "unauthorized" }, { status: 401 });
  // Other config is only revealed to an authenticated caller.
  const encKey = process.env.SESSION_ENC_KEY;
  if (!encKey) return Response.json({ error: "server misconfigured" }, { status: 500 });

  const minTradeUsd = Number(process.env.MIN_TRADE_USD);
  const repo = getRepo();
  const report = await runTick({
    repo,
    reads: { readHoldings, readTwapPrices, readGuardLimits, sizeByImpact },
    exec: executeOrders,
    simulate: simulateCalls,
    // Task 9 replaces this with the Telegram team alert.
    alert: async (text) => console.error(`[team-alert] ${text}`),
    now: () => new Date(),
    env: {
      paused: process.env.AGENT_PAUSED === "true",
      minTradeUsd: Number.isFinite(minTradeUsd) && minTradeUsd > 0 ? minTradeUsd : RULES.minTradeUsdFloor,
      sessionEncKey: encKey,
    },
  });
  await repo.gcPendingSessions(new Date(Date.now() - PENDING_SESSION_TTL_MS));
  return Response.json(report);
}
