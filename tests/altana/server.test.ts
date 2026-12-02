import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AltanaError } from "@altananetwork/sdk";
import {
  ContractFunctionRevertedError, decodeFunctionData, encodeAbiParameters, encodeErrorResult, encodeEventTopics,
  pad, parseAbi, type TransactionReceipt,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { toDataSuffix } from "@celo/attribution-tags";
import { guardAbi } from "@/lib/chain/guardAbi";
import { sessionKeyId } from "@/lib/chain/reads";
import { GUARD_V1, TOKENS } from "@/lib/config";
import { classifyError, executeOrders, reconcileOrders, simulateCalls, type GuardCall } from "@/lib/altana/server";

type Log = TransactionReceipt["logs"][number];

const GUARD = "0x9999999999999999999999999999999999999999" as const;
const WALLET = "0x1111111111111111111111111111111111111111" as const;
const SECRET = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const ACCOUNT = privateKeyToAccount(SECRET);
const BUY_PATH = `0x${TOKENS.USDT.address.slice(2)}000bb8${TOKENS.XAUT0.address.slice(2)}`.toLowerCase() as `0x${string}`;
const SELL_PATH = `0x${TOKENS.XAUT0.address.slice(2)}000bb8${TOKENS.USDT.address.slice(2)}`.toLowerCase() as `0x${string}`;
const sell: GuardCall = { path: SELL_PATH, amountIn: 5_000n, minOut: 18_000_000n, deadline: 2_000_000_000n };
const buy: GuardCall = { path: BUY_PATH, amountIn: 20_000_000n, minOut: 5_000n, deadline: 2_000_000_000n };

const revert = (errorName: string, args: readonly unknown[] = []) =>
  new ContractFunctionRevertedError({
    abi: guardAbi, functionName: "rebalanceSwap",
    data: encodeErrorResult({ abi: guardAbi, errorName: errorName as never, args: args as never }),
  });
const revertString = (reason: string) =>
  new ContractFunctionRevertedError({
    abi: guardAbi, functionName: "rebalanceSwap",
    data: encodeErrorResult({ abi: parseAbi(["error Error(string)"]), errorName: "Error", args: [reason] }),
  });
const altana = (code: AltanaError["code"]) => new AltanaError({ code, statement: "x.", action: "y." });

beforeEach(() => {
  vi.stubEnv("GUARD_ADDRESS", GUARD);
  vi.stubEnv("ATTRIBUTION_CODE", "celo_400e6a5862d6");
});
afterEach(() => vi.unstubAllEnvs());

describe("classifyError", () => {
  it("call_not_permitted invalidates the session only when the key is also invalid on-chain (R25)", () => {
    expect(classifyError(altana("call_not_permitted"), false)).toEqual({ kind: "session_invalid", code: "call_not_permitted" });
    expect(classifyError(altana("call_not_permitted"), true)).toEqual({ kind: "transient", code: "call_not_permitted" });
  });
  it("session_expired invalidates the session only when the key is also invalid on-chain (R25)", () => {
    expect(classifyError(altana("session_expired"), false)).toEqual({ kind: "session_invalid", code: "session_expired" });
    expect(classifyError(altana("session_expired"), true)).toEqual({ kind: "transient", code: "session_expired" });
  });
  it("any error with the session no longer valid on-chain invalidates it", () => {
    expect(classifyError(new Error("fetch failed"), false).kind).toBe("session_invalid");
    expect(classifyError(revert("PriceDeviation", [10n, 5n]), false).kind).toBe("session_invalid");
  });
  it.each([
    ["PriceDeviation", revert("PriceDeviation", [10n, 5n])],
    ["DailyNotionalExceeded", revert("DailyNotionalExceeded", [1n, 2n])],
    ["DailySwapsExceeded", revert("DailySwapsExceeded")],
    ["OLD", revertString("OLD")],
    ["Too little received", revertString("Too little received")],
    ["spend_limit_exceeded", altana("spend_limit_exceeded")],
    ["relay_unreachable", altana("relay_unreachable")],
  ])("%s is transient", (code, e) => {
    expect(classifyError(e, true)).toEqual({ kind: "transient", code });
  });
  it("plain network errors are transient with their first line as code", () => {
    expect(classifyError(new Error("fetch failed\nstack"), true)).toEqual({ kind: "transient", code: "fetch failed" });
  });
});

// Minimal fake of the viem public client surface simulateCalls uses.
function fakeClient(usdt: bigint, failOn?: (args: readonly unknown[]) => Error | undefined) {
  const sims: (readonly unknown[])[] = [];
  return {
    sims,
    client: {
      readContract: async () => usdt,
      simulateContract: async (p: { args: readonly unknown[]; account: unknown; address: unknown }) => {
        expect(p.account).toBe(WALLET);
        expect(p.address).toBe(GUARD);
        sims.push(p.args);
        const e = failOn?.(p.args);
        if (e) throw e;
        return { result: 0n };
      },
    },
  };
}

describe("simulateCalls", () => {
  it("simulates each call from the wallet; ok when all pass", async () => {
    const f = fakeClient(100_000_000n);
    expect(await simulateCalls(WALLET, [sell, buy], f.client as never)).toEqual({ ok: true });
    expect(f.sims).toEqual([[sell.path, sell.amountIn, sell.minOut, sell.deadline], [buy.path, buy.amountIn, buy.minOut, buy.deadline]]);
  });
  it("returns the decoded guard error name", async () => {
    const f = fakeClient(100_000_000n, () => revert("PriceDeviation", [10n, 5n]));
    expect(await simulateCalls(WALLET, [sell], f.client as never)).toEqual({ ok: false, code: "PriceDeviation" });
  });
  it("buys funded by earlier sells are simulated only up to the USDT the wallet already holds", async () => {
    const f = fakeClient(5_000_000n);
    expect(await simulateCalls(WALLET, [sell, buy], f.client as never)).toEqual({ ok: true });
    expect(f.sims[1]).toEqual([buy.path, 5_000_000n, (buy.minOut * 5_000_000n) / buy.amountIn, buy.deadline]);
  });
  it("skips simulating a buy when held USDT is below the guard minimum notional", async () => {
    const f = fakeClient(500_000n);
    expect(await simulateCalls(WALLET, [sell, buy], f.client as never)).toEqual({ ok: true });
    expect(f.sims).toHaveLength(1);
  });
  it("an RPC failure is a failed simulation (retry later), never ok", async () => {
    const f = fakeClient(100_000_000n, () => new Error("socket hang up"));
    expect(await simulateCalls(WALLET, [sell], f.client as never)).toEqual({ ok: false, code: "socket hang up" });
  });
});

function swapLog(amountIn: bigint, amountOut: bigint, selling = false): Log {
  return {
    address: GUARD,
    topics: encodeEventTopics({ abi: guardAbi, eventName: "RebalanceSwap", args: { wallet: WALLET } }) as never,
    data: encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
      [selling ? TOKENS.XAUT0.address : TOKENS.USDT.address, selling ? TOKENS.USDT.address : TOKENS.XAUT0.address, amountIn, amountOut, amountIn],
    ),
  } as unknown as Log;
}
function usdtTransfer(from: `0x${string}`, to: `0x${string}`, value: bigint): Log {
  return {
    address: TOKENS.USDT.address,
    topics: [
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", pad(from), pad(to),
    ],
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
  } as unknown as Log;
}

function fakeIo(over: Partial<Parameters<typeof executeOrders>[1]> = {}) {
  const sent: { session: { walletAddress: string; publicKey: string; permissions: unknown }; calls: { to: string; data: `0x${string}` }[] }[] = [];
  const io = {
    execute: async (session: never, calls: never) => {
      sent.push({ session, calls });
      return { callsId: "0x01", status: "CONFIRMED", transactionHash: "0xabc" } as never;
    },
    isSessionValid: vi.fn(async () => true),
    getReceipt: async () => ({ status: "success", logs: [swapLog(5_000n, 18_500_000n, true), swapLog(20_000_000n, 5_400n), usdtTransfer(WALLET, GUARD, 20_000_000n), usdtTransfer(WALLET, "0x00000000000000000000000000000000000000fe", 10_000n)] }) as never,
    ...over,
  };
  return { io, sent };
}
const args = { sessionSecret: SECRET, wallet: WALLET, sessionAddress: ACCOUNT.address, calls: [sell, buy] };

describe("executeOrders", () => {
  it("refuses to send without ATTRIBUTION_CODE", async () => {
    vi.stubEnv("ATTRIBUTION_CODE", "");
    const { io, sent } = fakeIo();
    await expect(executeOrders(args, io)).rejects.toThrow(/ATTRIBUTION_CODE/);
    expect(sent).toHaveLength(0);
  });

  it("refuses a malformed ATTRIBUTION_CODE", async () => {
    vi.stubEnv("ATTRIBUTION_CODE", "Bad Code");
    const { io, sent } = fakeIo();
    await expect(executeOrders(args, io)).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });

  it("the calls handed to the adapter already carry the ERC-8021 tag on the last call (R23)", async () => {
    const { io, sent } = fakeIo();
    await executeOrders(args, io);
    const tag = toDataSuffix(["altana", "celo_400e6a5862d6"]).slice(2).toLowerCase();
    expect(sent[0].calls.at(-1)!.data.toLowerCase().endsWith(tag)).toBe(true);
    expect(sent[0].calls[0].data.toLowerCase().endsWith(tag)).toBe(false);
  });

  it("sends one execute with every rebalanceSwap call and the session key", async () => {
    const { io, sent } = fakeIo();
    const r = await executeOrders(args, io);
    expect(sent).toHaveLength(1);
    expect(sent[0].session.walletAddress).toBe(WALLET);
    expect(sent[0].session.publicKey).toBe(ACCOUNT.publicKey);
    expect(sent[0].calls.map((c) => c.to)).toEqual([GUARD, GUARD]);
    const decoded = sent[0].calls.map((c) => decodeFunctionData({ abi: guardAbi, data: c.data }));
    expect(decoded.map((d) => d.functionName)).toEqual(["rebalanceSwap", "rebalanceSwap"]);
    expect(decoded[1].args).toEqual([buy.path, buy.amountIn, buy.minOut, buy.deadline]);
    expect(r).toEqual({ status: "ok", txHash: "0xabc", amountsOut: [18_500_000n, 5_400n], feeUsd: 0.01 });
  });

  it("a thrown AltanaError is classified after checking the session on-chain", async () => {
    const { io } = fakeIo({ execute: async () => { throw altana("spend_limit_exceeded"); } });
    expect(await executeOrders(args, io)).toEqual({ status: "failed", kind: "transient", code: "spend_limit_exceeded" });
    expect(io.isSessionValid).toHaveBeenCalledWith(WALLET, sessionKeyId(ACCOUNT.publicKey));
  });

  it("a transport failure after submission has an unknown outcome", async () => {
    const { io } = fakeIo({
      execute: async () => { throw new Error("fetch failed"); },
      isSessionValid: vi.fn(async () => { throw new Error("rpc down"); }),
    });
    expect(await executeOrders(args, io)).toMatchObject({ status: "pending" });
  });

  it("a failed relay bundle alone cannot authorize a second send", async () => {
    const { io } = fakeIo({ execute: async () => ({ callsId: "0x01", status: "FAILED", statusCode: 500, transactionHash: "0xdef" }) as never, getReceipt: async () => ({ status: "reverted", logs: [] }) });
    expect(await executeOrders(args, io)).toMatchObject({ status: "pending", callsId: "0x01" });
  });

  it("persists the submission id before the first receipt lookup, including a fast confirmation", async () => {
    const saved = vi.fn(async () => {});
    const lookupCalls = vi.fn(async () => {
      expect(saved).toHaveBeenCalledWith({ callsId: "0x01", txHash: undefined });
      return "0xabc" as const;
    });
    const { io } = fakeIo({ execute: async () => ({ callsId: "0x01", status: "PENDING" }) as never });
    const result = await executeOrders({ ...args, onSubmitted: saved }, { ...io, lookupCalls });
    expect(result.status).toBe("ok");
    expect(saved).toHaveBeenCalledWith({ callsId: "0x01", txHash: "0xabc" });
  });

  it("a timed-out PENDING retains the callsId for recovery", async () => {
    const { io } = fakeIo({ execute: async () => ({ callsId: "0x01", status: "PENDING" }) as never });
    expect(await executeOrders(args, io)).toMatchObject({ status: "pending", callsId: "0x01" });
  });

  it("a confirmed tx with an unreadable receipt stays pending with its hash", async () => {
    const { io } = fakeIo({ getReceipt: async () => { throw new Error("rpc down"); } });
    expect(await executeOrders(args, io)).toMatchObject({ status: "pending", txHash: "0xabc" });
  });

  it("a secret that does not match the session address is never sent", async () => {
    const { io, sent } = fakeIo();
    const r = await executeOrders({ ...args, sessionAddress: WALLET }, io);
    expect(r).toEqual({ status: "failed", kind: "session_invalid", code: "session_key_mismatch" });
    expect(sent).toHaveLength(0);
  });
});


describe("batch receipt reconciliation", () => {
  const expected = [{ tokenIn: TOKENS.USDT.address, tokenOut: TOKENS.XAUT0.address, amountIn: 20_000_000n }];
  const txHash = "0xabc" as const;
  const lookupCalls = vi.fn(async () => txHash);
  it("resolves a callsId with a matching guard receipt without signing", async () => {
    const getReceipt = vi.fn(async () => ({ status: "success" as const, logs: [swapLog(20_000_000n, 5_400n)] }));
    await expect(reconcileOrders(WALLET, expected, { callsId: "0x01" }, { lookupCalls, getReceipt }))
      .resolves.toEqual({ status: "ok", txHash, amountsOut: [5_400n], feeUsd: 0 });
    expect(getReceipt).toHaveBeenCalledWith(txHash);
  });
  it("reconciles a batch the v1 guard settled after GUARD_ADDRESS moved to v2", async () => {
    const getReceipt = vi.fn(async () => ({ status: "success" as const, logs: [{ ...swapLog(20_000_000n, 5_400n), address: GUARD_V1 } as Log] }));
    await expect(reconcileOrders(WALLET, expected, { txHash }, { lookupCalls, getReceipt }))
      .resolves.toEqual({ status: "ok", txHash, amountsOut: [5_400n], feeUsd: 0 });
  });
  it("leaves a receipt with the wrong input amount pending", async () => {
    const getReceipt = async () => ({ status: "success" as const, logs: [swapLog(42n, 5_400n)] });
    await expect(reconcileOrders(WALLET, expected, { txHash }, { lookupCalls, getReceipt }))
      .resolves.toMatchObject({ status: "pending", code: "receipt_mismatch", txHash });
  });
});
