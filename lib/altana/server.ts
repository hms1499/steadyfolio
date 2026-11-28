import {
  CELO, altanaErrorOf, createClient, signerFromPrivateKey,
  type Call, type ExecuteResult, type Session, type SpendPermission,
} from "@altananetwork/sdk";
import {
  BaseError, ContractFunctionRevertedError, encodeFunctionData, erc20Abi, formatUnits, parseEventLogs, type TransactionReceipt,
} from "viem";
import { sessionPermissions, tagged } from "@/lib/altana/session";
import { publicClient } from "@/lib/chain/client";
import { guardAbi } from "@/lib/chain/guardAbi";
import { isSessionValid, sessionKeyId } from "@/lib/chain/reads";
import { TOKENS } from "@/lib/config";

type Hex = `0x${string}`;
export type GuardCall = { path: Hex; amountIn: bigint; minOut: bigint; deadline: bigint };
export type ExecResult = { status: "ok"; txHash: Hex; amountsOut: bigint[]; feeUsd: number }
  | { status: "failed"; kind: "session_invalid" | "transient"; code: string };

const GUARD_MIN_NOTIONAL = 1_000_000n; // 1 USDT, the guard's minNotional
// Fee in USDT (spike 2.1): the relay refuses CELO's ERC-20 address as a fee token, and native CELO needs a spend
// cap on the native token that our grants don't carry. The session's USDT cap covers it; the tick keeps a buffer.
const FEE_TOKEN = TOKENS.USDT.address;

function guardAddress(): Hex {
  const g = process.env.GUARD_ADDRESS as Hex | undefined;
  if (!g) throw new Error("GUARD_ADDRESS not set");
  return g;
}

const firstLine = (s: string) => s.split("\n")[0].slice(0, 200);

/** Short machine code for a failure: Altana code, guard/router revert name or reason, else the message's first line. */
function errorCode(e: unknown): string {
  const alt = altanaErrorOf(e);
  if (alt) return alt.code === "unknown" && alt.relayMessage ? firstLine(alt.relayMessage) : alt.code;
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.reason ?? r.data?.errorName ?? r.signature ?? "reverted";
  }
  return firstLine(e instanceof Error ? e.message : String(e));
}

/**
 * Only a key the chain no longer accepts invalidates a session; everything else is retried later.
 * R25 (deliberate deviation from spec 6.3): the SDK infers `call_not_permitted` and `session_expired` by regex over
 * relay text, so a descriptor mismatch could invalidate every user's session. Neither counts unless isValidKey is
 * also false; with a still-valid key both are transient (retry in 1 h, team alert after 3 failures). Real expiry is
 * enforced by our DB expires_at (expireSessions).
 */
export function classifyError(e: unknown, sessionStillValid: boolean): { kind: "session_invalid" | "transient"; code: string } {
  const code = errorCode(e);
  if (!sessionStillValid) return { kind: "session_invalid", code };
  return { kind: "transient", code };
}

type SimClient = Pick<typeof publicClient, "readContract" | "simulateContract">;

const isBuy = (path: Hex) => path.slice(0, 42).toLowerCase() === TOKENS.USDT.address.toLowerCase();

/**
 * eth_call each rebalanceSwap from the wallet (forno has no eth_simulateV1, so no batch simulation).
 * An isolated call cannot see USDT the batch's sells will produce, so a buy is simulated only up to the USDT
 * the wallet already holds (scaled minOut), and skipped below the guard minimum. Anything that fails —
 * including the RPC itself — is reported as not ok, so the caller retries instead of paying a fee.
 */
export async function simulateCalls(wallet: Hex, calls: GuardCall[], client: SimClient = publicClient): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    const guard = guardAddress();
    let usdt = await client.readContract({ address: TOKENS.USDT.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet] });
    for (const c of calls) {
      let { amountIn, minOut } = c;
      if (isBuy(c.path)) {
        if (usdt < GUARD_MIN_NOTIONAL) continue;
        if (usdt < amountIn) [amountIn, minOut] = [usdt, (minOut * usdt) / amountIn];
        usdt -= amountIn;
      }
      await client.simulateContract({ account: wallet, address: guard, abi: guardAbi, functionName: "rebalanceSwap", args: [c.path, amountIn, minOut, c.deadline] });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}

export type AltanaIo = {
  /** Sends `calls` exactly as given: they are already tagged. */
  execute(session: Session, calls: readonly Call[]): Promise<ExecuteResult>;
  isSessionValid(wallet: Hex, keyId: Hex): Promise<boolean>;
  getReceipt(hash: Hex): Promise<Pick<TransactionReceipt, "logs">>;
};

const altanaIo: AltanaIo = {
  // R23: SDK attribution off. With it on, the SDK retries a refused tagged prepare with the untagged calls
  // (internal/relay.js prepareTaggedIntent), which could land an untagged swap. We tag the calls ourselves.
  execute: (session, calls) =>
    createClient({ chains: [CELO], attribution: false, agentIdentity: false }).execute({ session, calls, feeToken: FEE_TOKEN }),
  isSessionValid,
  getReceipt: (hash) => publicClient.getTransactionReceipt({ hash }),
};

/**
 * One Altana `execute` from the user's wallet, signed by the session key, carrying every rebalanceSwap and the
 * ERC-8021 app code. The secret only lives in the SDK signer (non-enumerable); it never reaches a result or error.
 * `expiry`/`caps` describe the grant (unix seconds; spend caps) — rebuilt into the same descriptor the browser granted.
 */
export async function executeOrders(
  a: { sessionSecret: Hex; wallet: Hex; sessionAddress: Hex; calls: GuardCall[]; expiry?: number; caps?: readonly SpendPermission[] },
  io: AltanaIo = altanaIo,
): Promise<ExecResult> {
  const appCode = process.env.ATTRIBUTION_CODE;
  if (!appCode) throw new Error("ATTRIBUTION_CODE not set: refusing to send an untagged transaction");
  const guard = guardAddress();
  const signer = signerFromPrivateKey(a.sessionSecret);
  if (signer.address.toLowerCase() !== a.sessionAddress.toLowerCase()) return { status: "failed", kind: "session_invalid", code: "session_key_mismatch" };

  const session: Session = {
    walletAddress: a.wallet,
    signer,
    publicKey: signer.publicKey,
    permissions: sessionPermissions(guard, a.caps ?? []),
    expiry: a.expiry ?? 0,
  };
  const calls = tagged(a.calls.map((c) => ({
    to: guard, value: 0n,
    data: encodeFunctionData({ abi: guardAbi, functionName: "rebalanceSwap", args: [c.path, c.amountIn, c.minOut, c.deadline] }),
  })), appCode, { session: true });

  let res: ExecuteResult;
  try {
    res = await io.execute(session, calls);
    // PENDING = the SDK's wait timed out; it may still land, the next tick re-reads balances either way.
    if (res.status !== "CONFIRMED" || !res.transactionHash)
      throw new Error(`relay ${res.status} (status ${res.statusCode ?? "-"}, tx ${res.transactionHash ?? "-"}, calls ${res.callsId})`);
  } catch (e) {
    const valid = await io.isSessionValid(a.wallet, sessionKeyId(signer.publicKey)).catch(() => true); // unknown ≠ invalid
    return { status: "failed", ...classifyError(e, valid) };
  }

  // The batch landed: from here on it is "ok" whatever the receipt read does.
  try {
    const { logs } = await io.getReceipt(res.transactionHash);
    const w = a.wallet.toLowerCase();
    const amountsOut = parseEventLogs({ abi: guardAbi, eventName: "RebalanceSwap", logs })
      .filter((l) => l.address.toLowerCase() === guard.toLowerCase() && l.args.wallet.toLowerCase() === w)
      .map((l) => l.args.amountOut);
    // Fee = USDT the wallet sent to anyone but the guard (the guard pulls buys' USDT). shortcut: 0 if the relay
    // fee left no Transfer log; check against a live receipt when the guard is deployed.
    const feeRaw = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs })
      .filter((l) => l.address.toLowerCase() === TOKENS.USDT.address.toLowerCase() && l.args.from.toLowerCase() === w && l.args.to.toLowerCase() !== guard.toLowerCase())
      .reduce((s, l) => s + l.args.value, 0n);
    return { status: "ok", txHash: res.transactionHash, amountsOut, feeUsd: Number(formatUnits(feeRaw, TOKENS.USDT.decimals)) };
  } catch {
    return { status: "ok", txHash: res.transactionHash, amountsOut: [], feeUsd: 0 };
  }
}
