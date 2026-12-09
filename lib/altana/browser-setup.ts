import { RELAY_URL } from "@altananetwork/sdk";
import type { Hex } from "viem";
import { buildSessionGrant, buildSetupCalls, buildStopCalls } from "./client";
import { capsFromJson, type SpendCap } from "./session";
import { altana, SIGNED_TEXT, signerOf, type StoredWallet } from "./browser";
import { activateWhenVisible } from "./onboard";
import { removeSetup, resumeSetup, type SetupSnapshot } from "./recovery";
import type { PresetId } from "@/lib/config";

export type BrowserSetup = { status: "none" | "active" } | { status: "pending" | "closing"; snapshot: SetupSnapshot };
const recoveryUrl = (wallet: Hex) => "/api/session-key/recovery?wallet=" + wallet;
async function request(url: string, body?: unknown) {
  const r = await fetch(url, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error ?? `HTTP ${r.status}`);
  return result;
}
export const getBrowserSetup = (wallet: Hex): Promise<BrowserSetup> => request(recoveryUrl(wallet));

export async function setupDestination(wallet: Hex) {
  const state = await getBrowserSetup(wallet);
  if (state.status === "active") {
    await request(recoveryUrl(wallet), { action: "dashboard" });
    return "/dashboard";
  }
  return state.status === "none" ? "/deposit" : "/approve";
}

// "approve" and "narrow" are kept for markers signed before the two-prompt setup.
type Operation = "approve" | "grant" | "narrow" | "configure" | "revoke" | "clear";
const markerKey = (s: SetupSnapshot) => "steadyfolio.signed." + s.sessionAddress.toLowerCase();

// Save only the operation name once the passkey actually signed, before returning the assertion to the relay,
// and tell the user the prompt is done: the SDK then waits for Celo, up to a minute on a grant.
function trackedSigner(wallet: StoredWallet, s: SetupSnapshot, operation: Operation, step: (message: string) => void) {
  return signerOf(wallet, () => { localStorage.setItem(markerKey(s), operation); step(SIGNED_TEXT); });
}

export async function awaitingConfirmation(s: SetupSnapshot) {
  const [op, callsId] = (localStorage.getItem(markerKey(s)) ?? "").split("/");
  if (!op) return false;
  const visible = (op === "approve" && !s.missingApprovals.length && s.limitsMatch)
    || (op === "grant" && s.grant !== "absent") || (op === "narrow" && s.grant !== "wildcard") || (op === "revoke" && s.grant === "absent")
    || (op === "clear" && !s.approvedTokens.length)
    || (op === "configure" && !s.missingApprovals.length && s.limitsMatch && s.grant !== "wildcard" && !s.v1ApprovedTokens.length);
  let failed = false;
  if (!visible && callsId) {
    try {
      const result = await fetch(RELAY_URL, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(4000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "wallet_getCallsStatus", params: [callsId] }),
      });
      const code = result.ok ? (await result.json()).result?.status : undefined;
      failed = code === "FAILED" || (typeof code === "number" && code >= 300 && code < 700);
    } catch { /* Keep the signed step pending while the relay is unavailable. */ }
  }
  // Kept once visible: a later read from a lagging RPC node must still count as waiting, not as an unsigned step.
  if (failed) localStorage.removeItem(markerKey(s));
  return !visible && !failed;
}

export async function changeSetup(wallet: StoredWallet, preset: PresetId | null | undefined, removing: boolean,
  step: (message: string) => void) {
  // Serialize check → prompt across tabs, including the first request that sets the setup cookie.
  return navigator.locks.request("steadyfolio.setup." + wallet.address.toLowerCase(), { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Setup is open in another tab. Check status after that step finishes.");
    const url = recoveryUrl(wallet.address);
    const status = await getBrowserSetup(wallet.address);
    if (status.status === "active") {
      await request(url, { action: "dashboard" });
      return "/dashboard";
    }
    if (status.status === "none") {
      if (removing) return "/start";
      if (!preset) throw new Error("Choose a portfolio first.");
      await request("/api/session-key", { wallet: wallet.address, preset });
    }
    if (status.status === "closing" && !removing) throw new Error("Finish removing access first.");
    const read = async () => {
      const current = await getBrowserSetup(wallet.address);
      if (!("snapshot" in current)) throw new Error("Setup changed. Check status again.");
      if (await awaitingConfirmation(current.snapshot)) throw new Error("A signed step is awaiting confirmation. Check status again before signing.");
      return current.snapshot;
    };
    const client = altana();
    const w = { address: wallet.address };
    const ownerBatch = async (s: SetupSnapshot, op: "configure" | "clear") => {
      step(op === "clear" ? "Remove the remaining guard approvals."
        : "Step 2 of 2: allow the guard, set its daily limits and lock the session to it.");
      const calls = op === "clear" ? buildStopCalls({ guard: s.guard, tokens: s.approvedTokens })
        : buildSetupCalls({ wallet: s.wallet, guard: s.guard, tokens: s.missingApprovals,
            maxNotionalPerDayUsdt: s.limitsMatch ? undefined : BigInt(s.maxNotionalPerDayUsdt),
            sessionPublicKey: s.grant === "wildcard" ? s.sessionPublicKey : undefined, clearV1: s.v1ApprovedTokens });
      const result = await client.execute({ wallet: w, signer: trackedSigner(wallet, s, op, step), calls });
      if (result.status === "PENDING") localStorage.setItem(markerKey(s), op + "/" + result.callsId);
      if (result.status === "FAILED") localStorage.removeItem(markerKey(s));
      if (result.status !== "CONFIRMED") throw new Error(`Wallet transaction ${result.status.toLowerCase()}. Check status again.`);
    };
    if (removing) {
      await read();
      await request(url, { action: "close" });
      await removeSetup({ read, clear: s => ownerBatch(s, "clear"), finish: () => request(url, { action: "finish" }),
        revoke: async s => {
          step("Revoke the session on your wallet.");
          const r = await client.revokeSession({ wallet: w, signer: trackedSigner(wallet, s, "revoke", step), session: s.sessionPublicKey });
          if (r.status !== "revoked") throw new Error("Revocation was not confirmed. Check status again.");
        },
      });
      return "/start";
    }
    await resumeSetup({ read, configure: s => ownerBatch(s, "configure"),
      grant: async s => {
        step("Step 1 of 2: grant the agent its limited session.");
        const options = buildSessionGrant({ ...s, caps: capsFromJson(s.caps) as SpendCap[] });
        try {
          await client.grantSession({ wallet: w, signer: trackedSigner(wallet, s, "grant", step), ...options });
        } catch (err) {
          // The single-chain SDK exposes a terminal relay code in its grant error.
          if (err instanceof Error && /status=FAILED \(relay code [3-6]\d{2}\)/.test(err.message))
            localStorage.removeItem(markerKey(s));
          throw err;
        }
      },
      activate: async s => { await activateWhenVisible(async (u, body) => {
        const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        return { status: r.status, json: await r.json().catch(() => ({})) };
      }, { wallet: w.address, sessionAddress: s.sessionAddress, preset: s.preset }); },
    });
    return "/dashboard";
  });
}
