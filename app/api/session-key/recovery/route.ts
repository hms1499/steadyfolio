import { isAddress } from "viem";
import { setupId } from "@/lib/altana/setup-cookie";
import { setupSnapshot } from "@/lib/altana/setup-state";
import { getRepo } from "@/lib/db/client";
import { issueAuthCookie } from "@/lib/auth";

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });

async function load(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  if (!wallet || !isAddress(wallet)) return { error: reply({ error: "Invalid wallet" }, 400) };
  const id = setupId(req, wallet);
  const row = id ? await getRepo().getSetup(wallet, id) : undefined;
  return { wallet, row };
}

export async function GET(req: Request) {
  const { error, row } = await load(req);
  if (error) return error;
  if (!row || row.status === "revoked" || row.status === "invalid") return reply({ status: "none" });
  if (row.status === "active") return reply({ status: "active" });
  try {
    return reply({ status: row.setup?.closing ? "closing" : "pending", snapshot: await setupSnapshot(row) });
  } catch (e) {
    console.error(`[recovery] snapshot failed: ${(e as Error).message}`);
    return reply({ error: "Could not verify permissions on Celo. Check status again." }, 503);
  }
}

export async function POST(req: Request) {
  const { error, wallet, row } = await load(req);
  if (error) return error;
  if (!row || !wallet) return reply({ error: "Setup not found on this browser" }, 404);
  const action = (await req.json().catch(() => null))?.action;
  if (action === "dashboard" && row.status === "active" && row.expiresAt && row.expiresAt.getTime() > Date.now()) {
    return Response.json({ ok: true }, { headers: { "set-cookie": issueAuthCookie(wallet), "cache-control": "no-store" } });
  }
  if (action !== "close" && action !== "finish") return reply({ error: "Invalid setup action" }, 400);
  if (row.status !== "pending" || await getRepo().getLivePortfolio(wallet)) return reply({ error: "Portfolio state changed" }, 409);
  if (action === "finish") {
    const chain = await setupSnapshot(row);
    if (chain.grant !== "absent" || chain.approvedTokens.length) return reply({ error: "Access is still present on-chain" }, 409);
  }
  const ok = await getRepo().closeSetup(row.id, action === "finish");
  return ok ? reply({ ok }) : reply({ error: "Setup changed. Check status again." }, 409);
}
