import type { Hex } from "viem";
import type { PresetId } from "@/lib/config";
import type { GrantState } from "@/lib/chain/setup";
import type { SpendCapJson } from "./session";

export type SetupSnapshot = {
  wallet: Hex; preset: PresetId; guard: Hex; maxNotionalPerDayUsdt: string;
  sessionAddress: Hex; sessionPublicKey: Hex; caps: SpendCapJson[]; expiry: number;
  missingApprovals: Hex[]; approvedTokens: Hex[]; limitsMatch: boolean;
  grant: GrantState; expired: boolean;
  /** Tokens still approved to guard v1 (a wallet moving to v2): cleared in the same owner batch. */
  v1ApprovedTokens: Hex[];
};

/** Grant first, then ONE owner batch (approvals, limits, narrowing, v1 clearing): two passkey prompts for a fresh setup. */
export async function resumeSetup(d: {
  read(): Promise<SetupSnapshot>;
  grant(s: SetupSnapshot): Promise<void>;
  /** Owner batch: missing approvals, limits, removal of the SDK-added Orchestrator wildcard, guard v1 approvals. */
  configure(s: SetupSnapshot): Promise<void>;
  activate(s: SetupSnapshot): Promise<void>;
}) {
  let s = await d.read();
  const check = (s: SetupSnapshot) => {
    if (s.expired) throw new Error("This setup expired. Remove its access before starting again.");
    if (s.grant === "mismatch") throw new Error("The on-chain permissions differ from the requested session. Remove access to close setup.");
  };
  const outstanding = (s: SetupSnapshot) => s.missingApprovals.length > 0 || !s.limitsMatch || s.grant === "wildcard" || s.v1ApprovedTokens.length > 0;
  check(s);
  if (s.grant === "absent") {
    await d.grant(s);
    s = await d.read();
    check(s);
    if (s.grant === "absent") throw new Error("Waiting for the session grant to confirm. Check status again.");
  }
  if (outstanding(s)) {
    await d.configure(s);
    s = await d.read();
    check(s);
  }
  if (s.missingApprovals.length || !s.limitsMatch) throw new Error("Waiting for the guard approvals to confirm. Check status again.");
  if (s.grant !== "valid") throw new Error("Waiting for the session permissions to confirm. Check status again.");
  await d.activate(s);
}

export async function removeSetup(d: {
  read(): Promise<SetupSnapshot>;
  revoke(s: SetupSnapshot): Promise<void>;
  clear(s: SetupSnapshot): Promise<void>;
  finish(): Promise<void>;
}) {
  let s = await d.read();
  if (s.grant !== "absent") {
    await d.revoke(s);
    s = await d.read();
    if (s.grant !== "absent") throw new Error("Waiting for session revocation to confirm. Check status again.");
  }
  if (s.approvedTokens.length) {
    await d.clear(s);
    s = await d.read();
  }
  if (s.grant !== "absent" || s.approvedTokens.length) throw new Error("Permissions are still visible on-chain. Check status again.");
  await d.finish();
}
