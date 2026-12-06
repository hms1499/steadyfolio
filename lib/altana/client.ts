import { keyHashForSessionOrKey, type Call, type GrantSessionOptions } from "@altananetwork/sdk";
import { encodeFunctionData, erc20Abi, getAddress, maxUint256, parseAbi, parseUnits } from "viem";
import { publicKeyToAddress } from "viem/accounts";
import type { GuardCall } from "@/lib/altana/server";
import { guardAbi } from "@/lib/chain/guardAbi";
import { ALTANA_ORCHESTRATOR, ANY_SELECTOR, ASSETS, GUARD_V1, RULES, TOKENS } from "@/lib/config";
import { investable, totalUsd, type Holdings, type Prices } from "@/lib/rebalance/weights";
import { sessionPermissions, tagged, type SpendCap } from "./session";

// Browser-side builders. Owner executes must run on an Altana client created with `attribution: false`:
// these batches are already tagged (R23) and the SDK would otherwise retry a refused prepare untagged.

type Hex = `0x${string}`;
export type SessionGrant = Pick<GrantSessionOptions, "permissions" | "expiry" | "sessionSigner">;

const CAP_FACTOR = (RULES.capShareBps * (10000 + RULES.capBufferBps)) / 1e8; // 50% + 10% buffer = 0.55

/**
 * Spec 6.1.1: per invested token, a daily cap of 50% of the portfolio value at grant (in that token) + 10%;
 * CELO (sell-only, v2 spec) gets its excess above the reserve `keepWei` at grant plus `celoFeeCapRaw`.
 */
export function capsFor(holdings: Holdings, prices: Prices, celoFeeCapRaw: bigint, keepWei: bigint): SpendCap[] {
  const inv = investable(holdings, keepWei);
  const capUsd = totalUsd(inv, prices) * CAP_FACTOR;
  const caps: SpendCap[] = ASSETS.map((a) => {
    const p = prices[a];
    if (!p || !Number.isFinite(p) || p <= 0) throw new Error(`capsFor: no price for ${a}`);
    const { decimals } = TOKENS[a];
    const raw = parseUnits((capUsd / p).toFixed(Math.min(decimals, 9)), decimals); // 9 dp absorbs float noise
    return { token: TOKENS[a].address, limit: raw, period: "day" };
  });
  // CELO is sell-only: the excess above the reserve at grant, plus the fee allowance.
  caps.push({ token: TOKENS.CELO.address, limit: (inv.CELO ?? 0n) + celoFeeCapRaw, period: "day" });
  return caps;
}

/** Portfolio value at grant, read back from the USDT cap (USDT is in every preset, price 1): no extra column. */
export function valueAtGrantUsd(caps: readonly { token?: `0x${string}`; limit: bigint }[]): number | null {
  const usdt = caps.find((c) => c.token?.toLowerCase() === TOKENS.USDT.address.toLowerCase());
  return usdt ? Number(usdt.limit) / 10 ** TOKENS.USDT.decimals / CAP_FACTOR : null;
}

// Literal env access so Next.js inlines it into the browser bundle.
const ownerTagged = (calls: Call[]) => tagged(calls, process.env.NEXT_PUBLIC_ATTRIBUTION_CODE, { session: false });
const approve = (token: Hex, spender: Hex, amount: bigint): Call =>
  ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] }) });
const setLimits = (guard: Hex, maxNotional: bigint): Call =>
  ({ to: guard, value: 0n, data: encodeFunctionData({ abi: guardAbi, functionName: "setLimits", args: [maxNotional, RULES.maxSwapsPerDay] }) });

export function buildOnboardingCalls(a: { guard: Hex; tokens: Hex[]; maxNotionalPerDayUsdt?: bigint }): readonly Call[] {
  const calls = a.tokens.map(t => approve(t, a.guard, maxUint256));
  if (a.maxNotionalPerDayUsdt !== undefined) calls.push(setLimits(a.guard, a.maxNotionalPerDayUsdt));
  return ownerTagged(calls);
}

/**
 * Options for `client.grantSession({wallet, signer, ...grant})`. Pass no `feeToken` there: it could add a fee cap
 * the server's descriptor lacks. The session key lives on the server, so the signer here only carries its public
 * key (all the grant reads) and cannot sign.
 */
export function buildSessionGrant(a: { sessionAddress: Hex; sessionPublicKey: Hex; guard: Hex; caps: readonly SpendCap[]; expiry: number }): SessionGrant {
  const address = publicKeyToAddress(a.sessionPublicKey);
  if (address.toLowerCase() !== a.sessionAddress.toLowerCase()) throw new Error("session public key does not match the session address");
  return {
    permissions: sessionPermissions(a.guard, a.caps),
    expiry: a.expiry,
    sessionSigner: { type: "privateKey", address, publicKey: a.sessionPublicKey, signDigest: async () => { throw new Error("the session key is held by the server"); } },
  };
}

const setCanExecuteAbi = parseAbi(["function setCanExecute(bytes32 keyHash, address target, bytes4 fnSel, bool can)"]);

/**
 * The one owner batch that finishes setup after the grant (one passkey prompt): clear guard v1 approvals (Move),
 * approve the guard for each missing token, set its limits, and remove the SDK-added Orchestrator wildcard.
 */
export function buildSetupCalls(a: {
  wallet: Hex; guard: Hex; tokens: Hex[]; maxNotionalPerDayUsdt?: bigint; sessionPublicKey?: Hex; clearV1?: Hex[];
}): readonly Call[] {
  const calls = [...(a.clearV1 ?? []).map(t => approve(t, GUARD_V1, 0n)), ...a.tokens.map(t => approve(t, a.guard, maxUint256))];
  if (a.maxNotionalPerDayUsdt !== undefined) calls.push(setLimits(a.guard, a.maxNotionalPerDayUsdt));
  if (a.sessionPublicKey) calls.push({ to: a.wallet, value: 0n, data: encodeFunctionData({ abi: setCanExecuteAbi, functionName: "setCanExecute",
    args: [keyHashForSessionOrKey(a.sessionPublicKey), ALTANA_ORCHESTRATOR, ANY_SELECTOR, false] }) });
  return ownerTagged(calls);
}

export function buildStopCalls(a: { guard: Hex; tokens: Hex[] }): readonly Call[] {
  return ownerTagged(a.tokens.map((t) => approve(t, a.guard, 0n)));
}

/** Withdraw to USDT: the guard sells (planWithdrawToUsdt, overweight first), then one USDT transfer to `to`. */
export function buildWithdrawCalls(a: { guard: Hex; sells: GuardCall[]; usdt: Hex; to: string; amountRaw: bigint }): readonly Call[] {
  const to = getAddress(a.to); // throws on a malformed or wrongly checksummed address
  if (a.amountRaw <= 0n) throw new Error("withdraw amount must be positive");
  return ownerTagged([
    ...a.sells.map((c) => ({
      to: a.guard, value: 0n,
      data: encodeFunctionData({ abi: guardAbi, functionName: "rebalanceSwap", args: [c.path, c.amountIn, c.minOut, c.deadline] }),
    })),
    { to: a.usdt, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, a.amountRaw] }) },
  ]);
}

/** Send one token straight out of the wallet (owner only): works after Stop, when the guard has no approvals left. */
export function buildSendCalls(a: { token: Hex; to: string; amountRaw: bigint }): readonly Call[] {
  if (a.amountRaw <= 0n) throw new Error("send amount must be positive");
  return ownerTagged([{ to: a.token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [getAddress(a.to), a.amountRaw] }) }]);
}

/** New guard limits; increases take effect only after 24 h (guard rule). */
export function buildLimitUpdateCalls(a: { guard: Hex; maxNotionalPerDayUsdt: bigint }): readonly Call[] {
  return ownerTagged([setLimits(a.guard, a.maxNotionalPerDayUsdt)]);
}
