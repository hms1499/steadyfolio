import { attributionCodes, attributionTag, tagCalls, type Call, type SessionPermissions, type SpendPermission } from "@altananetwork/sdk";
import { toFunctionSelector } from "viem";

// Shared by the browser (grant, owner executes) and the server (session executes): no Node-only imports here.

type Hex = `0x${string}`;
export type SpendCap = { token: Hex; limit: bigint; period: "day" };
/** How caps are stored in session_keys.caps and sent over JSON: limit as a decimal string. */
export type SpendCapJson = { token: Hex; limit: string; period: "day" };

export const REBALANCE_SELECTOR = toFunctionSelector("rebalanceSwap(bytes,uint256,uint256,uint256)");

/**
 * The session's permissions. The browser grants exactly this and the server signs with exactly this:
 * the relay checks the descriptor, so any drift between the two fails every execute.
 */
export function sessionPermissions(guard: Hex, caps: readonly SpendPermission[]): SessionPermissions {
  return { calls: [{ to: guard, signature: REBALANCE_SELECTOR }], ...(caps.length ? { spend: caps } : {}) };
}

export const capsToJson = (caps: readonly SpendCap[]): SpendCapJson[] =>
  caps.map((c) => ({ token: c.token, limit: c.limit.toString(), period: c.period }));

export function capsFromJson(caps: unknown): SpendPermission[] {
  if (!Array.isArray(caps)) return [];
  return caps.map((c) => ({ limit: BigInt(c.limit), period: c.period, ...(c.token ? { token: c.token } : {}) }));
}

/**
 * R23: every call batch we cause carries our ERC-8021 tag, added here (clients run with SDK attribution off,
 * because the SDK retries a refused tagged prepare untagged). Throws rather than return an untagged batch.
 */
export function tagged(calls: readonly Call[], appCode: string | undefined, o: { session: boolean }): readonly Call[] {
  if (!appCode) throw new Error("attribution code not set: refusing to build an untagged transaction");
  const tag = attributionTag(attributionCodes(appCode)); // throws on a malformed code
  const out = tagCalls(calls, tag, o);
  if (!out.at(-1)?.data?.toLowerCase().endsWith(tag.slice(2).toLowerCase())) throw new Error("attribution tag missing: refusing to send");
  return out;
}
