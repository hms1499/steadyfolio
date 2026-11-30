import { timingSafeEqual } from "node:crypto";
import { tickMetrics } from "@/lib/agent/metrics";
import { runTick, type TickReport } from "@/lib/agent/tick";
import { altanaIo, executeOrders, lookupCalls, reconcileOrders, simulateCalls } from "@/lib/altana/server";
import { readGuardLimits, readHoldings, readTwapPrices, sizeByImpact } from "@/lib/chain/reads";
import { RULES } from "@/lib/config";
import { getRepo } from "@/lib/db/client";
import { teamAlert } from "@/lib/notify/alert";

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
  const metrics = tickMetrics();
  const repo = metrics.timedMethods("db", getRepo());
  const paused = process.env.AGENT_PAUSED === "true";
  const io = {
    execute: metrics.timed("relay", altanaIo.execute),
    isSessionValid: metrics.timed("rpc", altanaIo.isSessionValid),
    getReceipt: metrics.timed("rpc", altanaIo.getReceipt),
    lookupCalls: metrics.timed("relay", lookupCalls),
  };
  let report: TickReport = [];
  let completed = false;
  try {
    report = await runTick({
      repo,
      reads: metrics.timedMethods("rpc", { readHoldings, readTwapPrices, readGuardLimits, sizeByImpact }),
      exec: args => executeOrders(args, io),
      simulate: metrics.timed("rpc", simulateCalls),
      reconcile: (wallet, legs, ref) => reconcileOrders(wallet, legs, ref, io),
      alert: teamAlert,
      now: () => new Date(),
      onStarted: metrics.started,
      env: {
        paused,
        minTradeUsd: Number.isFinite(minTradeUsd) && minTradeUsd > 0 ? minTradeUsd : RULES.minTradeUsdFloor,
        sessionEncKey: encKey,
      },
    });
    await repo.gcPendingSessions(new Date(Date.now() - PENDING_SESSION_TTL_MS));
    completed = true;
    return Response.json(report);
  } finally {
    console.info(JSON.stringify({ event: "agent_tick", paused, completed, ...metrics.summary(report) }));
  }
}
