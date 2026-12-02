import type { Call } from "@altananetwork/sdk";
import { GUARD_TOKENS, TOKENS, type PresetId } from "@/lib/config";
import { buildNarrowSessionCalls, buildOnboardingCalls, buildSessionGrant, type SessionGrant } from "./client";
import { capsFromJson, type SpendCap } from "./session";

type Hex = `0x${string}`;
type Api = (url: string, body: unknown) => Promise<{ status: number; json: Record<string, unknown> }>;
type SessionKeyResponse = {
  sessionAddress: Hex; sessionPublicKey: Hex; caps: unknown; expiry: number; guard: Hex; maxNotionalPerDayUsdt: string;
};

const ACTIVATE_TRIES = 5;
const ACTIVATE_WAIT_MS = 3000; // the RPC behind isSessionValid can lag the grant by a block or two

/**
 * Spec 6.1 onboarding: server session key → owner batch (approve guard per token + setLimits) → grant the session
 * → remove the SDK-added Orchestrator wildcard → activate (sets the auth cookie). Re-running the approvals on a renewal is harmless. Each wallet step prompts the passkey; `step` names it for the UI.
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

  d.step("Allow the guard to swap your tokens and set its daily limits.");
  const exec = await d.execute(buildOnboardingCalls({
    guard: s.guard, tokens: GUARD_TOKENS.map((a) => TOKENS[a].address), maxNotionalPerDayUsdt: BigInt(s.maxNotionalPerDayUsdt),
  }));
  if (exec.status !== "CONFIRMED") throw new Error(`Approval transaction ${exec.status.toLowerCase()}${exec.transactionHash ? ` (${exec.transactionHash})` : ""}`);

  d.step("Grant the agent its limited 30-day session.");
  await d.grant(buildSessionGrant({
    sessionAddress: s.sessionAddress, sessionPublicKey: s.sessionPublicKey, guard: s.guard,
    caps: capsFromJson(s.caps) as SpendCap[], expiry: s.expiry,
  }));
  d.step("Limit the session to the guard contract.");
  const narrow = await d.execute(buildNarrowSessionCalls({ wallet: d.wallet, sessionPublicKey: s.sessionPublicKey }));
  if (narrow.status !== "CONFIRMED") throw new Error(`Permission transaction ${narrow.status.toLowerCase()}${narrow.transactionHash ? ` (${narrow.transactionHash})` : ""}`);
  d.step(null);

  for (let i = 1; ; i++) {
    const r = await d.api("/api/session-key/activate", { wallet: d.wallet, sessionAddress: s.sessionAddress, ...(d.preset ? { preset: d.preset } : {}) });
    if (r.status === 200) return { portfolioId: String(r.json.portfolioId) };
    const notYet = r.status === 409 && (r.json.error === "session not granted on-chain" || r.json.error === "session not narrowed on-chain");
    if (!notYet || i >= ACTIVATE_TRIES) throw new Error(`Could not activate the agent: ${r.json.error ?? r.status}`);
    await sleep(ACTIVATE_WAIT_MS);
  }
}
