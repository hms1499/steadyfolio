import type { Call } from "@altananetwork/sdk";
import { GUARD_TOKENS, TOKENS, type PresetId } from "@/lib/config";
import { buildSessionGrant, buildSetupCalls, type SessionGrant } from "./client";
import { capsFromJson, type SpendCap } from "./session";

type Hex = `0x${string}`;
type Api = (url: string, body: unknown) => Promise<{ status: number; json: Record<string, unknown> }>;
type SessionKeyResponse = {
  sessionAddress: Hex; sessionPublicKey: Hex; caps: unknown; expiry: number; guard: Hex; maxNotionalPerDayUsdt: string;
};

const ACTIVATE_TRIES = 5;
const ACTIVATE_WAIT_MS = 3000; // the RPC behind isSessionValid can lag the grant by a block or two

/**
 * Spec 6.1 onboarding, two passkey prompts: server session key → grant the session → one owner batch (approve the
 * guard per token, setLimits, remove the SDK-added Orchestrator wildcard) → activate (sets the auth cookie).
 * Re-running the approvals on a renewal is harmless; `step` names each wallet step for the UI.
 */
export async function onboard(d: {
  wallet: Hex;
  /** Omit to renew the session of the existing portfolio ("Update limits"). */
  preset?: PresetId;
  api: Api;
  execute: (calls: readonly Call[]) => Promise<{ status: string; transactionHash?: Hex }>;
  grant: (grant: SessionGrant) => Promise<unknown>;
  step: (text: string | null) => void;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ portfolioId: string }> {
  const sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const created = await d.api("/api/session-key", { wallet: d.wallet });
  if (created.status !== 200) throw new Error(`Could not prepare the agent key: ${created.json.error ?? created.status}`);
  const s = created.json as unknown as SessionKeyResponse;

  d.step("Step 1 of 2: grant the agent its limited 30-day session.");
  await d.grant(buildSessionGrant({
    sessionAddress: s.sessionAddress, sessionPublicKey: s.sessionPublicKey, guard: s.guard,
    caps: capsFromJson(s.caps) as SpendCap[], expiry: s.expiry,
  }));
  d.step("Step 2 of 2: allow the guard, set its daily limits and lock the session to it.");
  const exec = await d.execute(buildSetupCalls({
    wallet: d.wallet, guard: s.guard, tokens: GUARD_TOKENS.map((a) => TOKENS[a].address),
    maxNotionalPerDayUsdt: BigInt(s.maxNotionalPerDayUsdt), sessionPublicKey: s.sessionPublicKey,
  }));
  if (exec.status !== "CONFIRMED") throw new Error(`Setup transaction ${exec.status.toLowerCase()}${exec.transactionHash ? ` (${exec.transactionHash})` : ""}`);
  d.step(null);

  const r = await activateWhenVisible(d.api, { wallet: d.wallet, sessionAddress: s.sessionAddress, ...(d.preset ? { preset: d.preset } : {}) }, sleep);
  return { portfolioId: String(r.portfolioId) };
}

// The server's RPC node can be a block or two behind the one that just saw the grant or the owner batch land.
const LAGGING = ["session not granted on-chain", "session not narrowed on-chain", "on-chain setup differs from the requested permissions"];
export async function activateWhenVisible(api: Api, body: unknown, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  for (let i = 1; ; i++) {
    const r = await api("/api/session-key/activate", body);
    if (r.status === 200) return r.json;
    if (r.status !== 409 || !LAGGING.includes(String(r.json.error)) || i >= ACTIVATE_TRIES) throw new Error(`Could not activate the agent: ${r.json.error ?? r.status}`);
    await sleep(ACTIVATE_WAIT_MS);
  }
}
