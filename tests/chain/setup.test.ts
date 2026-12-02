import { beforeEach, describe, expect, it, vi } from "vitest";
import { keyHashForSessionOrKey } from "@altananetwork/sdk";
import { maxUint256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ALTANA_ORCHESTRATOR, ASSETS, GUARD_V1, TOKENS } from "@/lib/config";
import { REBALANCE_SELECTOR } from "@/lib/altana/session";
import { readSetupState } from "@/lib/chain/setup";

const rpc = vi.hoisted(() => ({ getBlockNumber: vi.fn(), getCode: vi.fn(), readContract: vi.fn(), multicall: vi.fn() }));
vi.mock("@/lib/chain/client", () => ({ publicClient: rpc }));
const wallet = "0x1111111111111111111111111111111111111111";
const guard = "0x2222222222222222222222222222222222222222";
const publicKey = privateKeyToAccount(("0x" + "11".repeat(32)) as `0x${string}`).publicKey;
const caps = ASSETS.map(a => ({ token: TOKENS[a].address, period: "day" as const, limit: "30000" }));
const setup = { wallet, guard, sessionPublicKey: publicKey, maxNotionalPerDayUsdt: "50000000", expiry: 2000000000, caps } as const;
const guardCall = guard + "0".repeat(16) + REBALANCE_SELECTOR.slice(2);
let reads: Record<string, unknown>;

beforeEach(() => {
  reads = {
    isValidKey: true, getKeys: [[{ expiry: setup.expiry, keyType: 2, isSuperAdmin: false }], [keyHashForSessionOrKey(publicKey)]],
    limitsOf: [50000000n, 24, 0n, 0, 0n, 0, 0n], canExecutePackedInfos: [guardCall],
    spendInfos: caps.map(c => ({ token: c.token, period: 2, limit: BigInt(c.limit) })),
    callCheckerInfos: [], approvedSignatureCheckers: [],
  };
  rpc.getBlockNumber.mockResolvedValue(100n);
  rpc.getCode.mockResolvedValue("0xef0100");
  rpc.multicall.mockResolvedValue([maxUint256, maxUint256, maxUint256, maxUint256, 0n]); // GUARD_TOKENS order, CELO last
  rpc.readContract.mockImplementation(async q => {
    expect(q.blockNumber).toBe(100n);
    if (!(q.functionName in reads)) throw Error("unexpected read");
    return reads[q.functionName];
  });
});

describe("on-chain onboarding checks", () => {
  it("checks actual allowances and a queued limit increase at one block", async () => {
    reads.limitsOf = [100n, 20, 0n, 0, 50000000n, 24, 1800000000n];
    expect(await readSetupState(setup)).toMatchObject({ grant: "valid", limitsMatch: true,
      missingApprovals: [TOKENS.CELO.address], approvedTokens: [TOKENS.USDT.address, TOKENS.XAUT0.address, TOKENS.WBTC.address, TOKENS.WETH.address] });
  });
  it("reports tokens still approved to guard v1 so the setup batch can clear them", async () => {
    rpc.multicall.mockImplementation(async (q: { contracts: { args: unknown[] }[] }) =>
      q.contracts[0].args[1] === GUARD_V1 ? [5n, 0n, maxUint256] : [maxUint256, maxUint256, maxUint256, maxUint256, maxUint256]);
    expect((await readSetupState(setup)).v1ApprovedTokens).toEqual([TOKENS.USDT.address, TOKENS.CELO.address]);
    expect((await readSetupState({ ...setup, guard: GUARD_V1 })).v1ApprovedTokens).toEqual([]);
  });
  it.each([
    ["canExecutePackedInfos", [guardCall, guard + "0".repeat(16) + "32323232"]],
    ["approvedSignatureCheckers", [guard]], ["callCheckerInfos", [{ target: guard, checker: wallet }]],
    ["spendInfos", []], ["isValidKey", false],
  ])("rejects a differing %s", async (name, value) => {
    reads[String(name)] = value;
    expect((await readSetupState(setup)).grant).toBe("mismatch");
  });
  it("reports the SDK-added Orchestrator wildcard as its own state, in either order", async () => {
    const wildcard = ALTANA_ORCHESTRATOR.toLowerCase() + "0".repeat(16) + "32323232";
    reads.canExecutePackedInfos = [guardCall, wildcard];
    expect((await readSetupState(setup)).grant).toBe("wildcard");
    reads.canExecutePackedInfos = [wildcard, guardCall];
    expect((await readSetupState(setup)).grant).toBe("wildcard");
    reads.canExecutePackedInfos = [guardCall, wildcard, guard + "0".repeat(16) + "32323232"];
    expect((await readSetupState(setup)).grant).toBe("mismatch");
    reads.canExecutePackedInfos = [wildcard];
    expect((await readSetupState(setup)).grant).toBe("mismatch");
  });
  it("distinguishes a fresh wallet from unavailable RPC", async () => {
    rpc.getCode.mockResolvedValue(undefined);
    reads.isValidKey = false;
    expect((await readSetupState(setup)).grant).toBe("absent");
    rpc.getCode.mockRejectedValue(new Error("RPC offline"));
    await expect(readSetupState(setup)).rejects.toThrow("RPC offline");
  });
  it("retries once when a load-balanced node does not have the pinned block yet", async () => {
    const read = rpc.readContract.getMockImplementation()!;
    rpc.readContract.mockImplementationOnce(async () => { throw new Error("block is out of range"); }).mockImplementation(read);
    expect((await readSetupState(setup)).grant).toBe("valid");
    expect(rpc.getBlockNumber).toHaveBeenCalledTimes(2);
  });
});
