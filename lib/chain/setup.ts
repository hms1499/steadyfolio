import { keyHashForSessionOrKey } from "@altananetwork/sdk";
import { erc20Abi, maxUint256, parseAbi, type Hex } from "viem";
import { ALTANA_ORCHESTRATOR, ANY_SELECTOR, GUARD_TOKENS, GUARD_V1, RULES, TOKENS, V1_TOKENS } from "@/lib/config";
import { REBALANCE_SELECTOR, type SpendCapJson } from "@/lib/altana/session";
import { guardAbi } from "./guardAbi";
import { publicClient } from "./client";
import { isSessionValid, sessionKeyId } from "./reads";

const accountAbi = parseAbi([
  "function getKeys() view returns ((uint40 expiry,uint8 keyType,bool isSuperAdmin,bytes publicKey)[],bytes32[])",
  "function canExecutePackedInfos(bytes32) view returns (bytes32[])",
  "function spendInfos(bytes32) view returns ((address token,uint8 period,uint256 limit,uint256 spent,uint256 lastUpdated,uint256 currentSpent,uint256 current)[])",
  "function callCheckerInfos(bytes32) view returns ((address target,address checker)[])",
  "function approvedSignatureCheckers(bytes32) view returns (address[])",
]);

export type GrantState = "absent" | "valid" | "wildcard" | "mismatch";

/** "wildcard": everything matches except the SDK-added Orchestrator any-selector entry, which the owner still has to remove. */
export async function readGrant(wallet: Hex, publicKey: Hex, guard: Hex, expiry: number, caps: SpendCapJson[], blockNumber: bigint): Promise<GrantState> {
  const hash = keyHashForSessionOrKey(publicKey);
  const account = { abi: accountAbi, address: wallet, blockNumber } as const;
  const [code, registered] = await Promise.all([
    publicClient.getCode({ address: wallet, blockNumber }), isSessionValid(wallet, sessionKeyId(publicKey), blockNumber),
  ]);
  const keys = code && code !== "0x" ? await publicClient.readContract({ ...account, functionName: "getKeys" }) : undefined;
  const key = keys?.[0][keys[1].indexOf(hash)];
  if (!key) return registered ? "mismatch" : "absent";
  if (!registered || key.isSuperAdmin || key.expiry !== expiry || key.keyType !== 2) return "mismatch";
  const args = [hash] as const;
  const [calls, spend, checkers, signatures] = await Promise.all([
    publicClient.readContract({ ...account, functionName: "canExecutePackedInfos", args }),
    publicClient.readContract({ ...account, functionName: "spendInfos", args }),
    publicClient.readContract({ ...account, functionName: "callCheckerInfos", args }),
    publicClient.readContract({ ...account, functionName: "approvedSignatureCheckers", args }),
  ]);
  const expected = guard.toLowerCase() + "0".repeat(16) + REBALANCE_SELECTOR.slice(2);
  const matchingCaps = spend.length === caps.length && caps.every(c => c.period === "day" && spend.some(
    s => s.token.toLowerCase() === c.token.toLowerCase() && s.period === 2 && s.limit === BigInt(c.limit)));
  const packed: readonly string[] = calls;
  if (!matchingCaps || checkers.length || signatures.length || !packed.includes(expected)) return "mismatch";
  const wildcard = ALTANA_ORCHESTRATOR.toLowerCase() + "0".repeat(16) + ANY_SELECTOR.slice(2);
  return packed.length === 1 ? "valid" : packed.length === 2 && packed.includes(wildcard) ? "wildcard" : "mismatch";
}

export type SetupDescriptor = {
  wallet: Hex; guard: Hex; sessionPublicKey: Hex; expiry: number; caps: SpendCapJson[]; maxNotionalPerDayUsdt: string;
};

/** Pinned reads at the latest block, retried once: a load-balanced RPC can name a block that the node serving the next call lacks ("block is out of range"). */
export async function atLatestBlock<T>(read: (blockNumber: bigint) => Promise<T>): Promise<T> {
  try { return await read(await publicClient.getBlockNumber({ cacheTime: 0 })); }
  catch {
    await new Promise(r => setTimeout(r, 1000));
    return read(await publicClient.getBlockNumber({ cacheTime: 0 }));
  }
}

export const readSetupState = (s: SetupDescriptor) => atLatestBlock(blockNumber => readSetupStateAt(s, blockNumber));

async function readSetupStateAt(s: SetupDescriptor, blockNumber: bigint) {
  const tokens = GUARD_TOKENS.map(a => TOKENS[a].address);
  const v1 = s.guard.toLowerCase() === GUARD_V1.toLowerCase() ? [] : V1_TOKENS;
  const [allowances, limits, grant, v1Allowances] = await Promise.all([
    publicClient.multicall({ blockNumber, allowFailure: false, contracts: tokens.map(address => ({
      address, abi: erc20Abi, functionName: "allowance", args: [s.wallet, s.guard],
    }) as const) }),
    publicClient.readContract({ address: s.guard, abi: guardAbi, functionName: "limitsOf", args: [s.wallet], blockNumber }),
    readGrant(s.wallet, s.sessionPublicKey, s.guard, s.expiry, s.caps, blockNumber),
    v1.length ? publicClient.multicall({ blockNumber, allowFailure: false, contracts: v1.map(address => ({
      address, abi: erc20Abi, functionName: "allowance", args: [s.wallet, GUARD_V1],
    }) as const) }) : Promise.resolve([] as bigint[]),
  ]);
  // A matching queued increase is already signed and will take effect after the guard's delay.
  const [notional, swaps] = limits[6] ? [limits[4], limits[5]] : [limits[0], limits[1]];
  return {
    approvedTokens: tokens.filter((_, i) => allowances[i] > 0n),
    missingApprovals: tokens.filter((_, i) => allowances[i] !== maxUint256),
    limitsMatch: notional === BigInt(s.maxNotionalPerDayUsdt) && swaps === RULES.maxSwapsPerDay, grant,
    expired: s.expiry * 1000 <= Date.now(),
    v1ApprovedTokens: v1.filter((_, i) => v1Allowances[i] > 0n),
  };
}
