import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDataSuffix } from "@celo/attribution-tags";
import { decodeFunctionData, erc20Abi, maxUint256, parseAbi, toFunctionSelector, type Hex } from "viem";
import { keyHashForSessionOrKey } from "@altananetwork/sdk";
import { privateKeyToAccount } from "viem/accounts";
import {
  buildLimitUpdateCalls, buildOnboardingCalls, buildSessionGrant, buildSendCalls, buildSetupCalls, buildStopCalls, buildWithdrawCalls, capsFor, valueAtGrantUsd,
} from "@/lib/altana/client";
import { capsFromJson, capsToJson, sessionPermissions } from "@/lib/altana/session";
import { guardAbi } from "@/lib/chain/guardAbi";
import { ALTANA_ORCHESTRATOR, CELO_FEE_RESERVE, CELO_KEEP_FLOOR, GUARD_TOKENS, GUARD_V1, TOKENS } from "@/lib/config";

const GUARD = "0x9999999999999999999999999999999999999999" as const;
const ACCT = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const TOKENS3 = [TOKENS.USDT.address, TOKENS.XAUT0.address, TOKENS.CELO.address];
const TAG = toDataSuffix(["altana", "celo_400e6a5862d6"]).slice(2).toLowerCase();
const PRICES = { USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 };
// $100 (40 USDT / $30 gold / $30 CELO) plus the kept 10 CELO.
const H100 = { USDT: 40_000_000n, XAUT0: 10_000n, CELO: 70n * 10n ** 18n };

const strip = (d: Hex | undefined): Hex => (d!.toLowerCase().endsWith(TAG) ? (d!.slice(0, -TAG.length) as Hex) : d!);
const dec = (abi: typeof guardAbi | typeof erc20Abi, d: Hex | undefined) => decodeFunctionData({ abi, data: strip(d) });
const expectTagged = (calls: readonly { data?: Hex }[]) => expect(calls.at(-1)!.data!.toLowerCase().endsWith(TAG)).toBe(true);

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_ATTRIBUTION_CODE", "celo_400e6a5862d6"));
afterEach(() => vi.unstubAllEnvs());

describe("capsFor", () => {
  it("$100 balanced → USDT cap 55 USDT, gold and CELO caps worth $55, CELO + fee cap", () => {
    const caps = capsFor(H100, PRICES, CELO_FEE_RESERVE, CELO_KEEP_FLOOR);
    const by = Object.fromEntries(caps.map((c) => [c.token, c]));
    expect(caps.every((c) => c.period === "day")).toBe(true);
    expect(by[TOKENS.USDT.address].limit).toBe(55_000_000n);
    expect(by[TOKENS.XAUT0.address].limit).toBe(18_333n); // 55 / 3000 XAUt0
    expect(by[TOKENS.CELO.address].limit).toBe(60n * 10n ** 18n + CELO_FEE_RESERVE); // the excess above the kept 10 + fee cap
    expect(by[TOKENS.CELO.address].limit >= CELO_FEE_RESERVE).toBe(true);
    expect(valueAtGrantUsd(caps)).toBeCloseTo(100);
  });
  it("$100 balanced v2 → caps for USDT, XAUT0, WBTC, WETH worth $55 each, CELO = excess + fee cap", () => {
    const caps = capsFor({ USDT: 100_000_000n, CELO: 12n * 10n ** 18n }, PRICES, CELO_FEE_RESERVE, CELO_KEEP_FLOOR);
    expect(caps.map((c) => c.token)).toEqual(GUARD_TOKENS.map((a) => TOKENS[a].address));
    expect(caps.map((c) => c.limit)).toEqual([
      55_550_000n, // 55% of $101: the 2 excess CELO ($1) count toward the value
      18_517n, // 55.55 / 3000 XAUt0, 6 dp
      55_550n, // 55.55 / 100000 WBTC, 8 dp
      18_516_667_000_000_000n, // 55.55 / 3000 WETH, 9 dp
      2n * 10n ** 18n + CELO_FEE_RESERVE,
    ]);
  });
  it("keeps the live reserve out of the CELO cap", () => {
    const caps = capsFor({ USDT: 100_000_000n, CELO: 20n * 10n ** 18n }, PRICES, CELO_FEE_RESERVE, 17n * 10n ** 18n);
    expect(caps.find((c) => c.token === TOKENS.CELO.address)!.limit).toBe(3n * 10n ** 18n + CELO_FEE_RESERVE);
  });
  it("throws without a price", () => {
    expect(() => capsFor(H100, { USDT: 1, XAUT0: 3000 }, CELO_FEE_RESERVE, CELO_KEEP_FLOOR)).toThrow(/WBTC/);
  });
});

describe("buildSessionGrant", () => {
  const caps = capsFor(H100, PRICES, CELO_FEE_RESERVE, CELO_KEEP_FLOOR);
  const grant = () => buildSessionGrant({ sessionAddress: ACCT.address, sessionPublicKey: ACCT.publicKey, guard: GUARD, caps, expiry: 2_000_000_000 });

  it("has exactly one call permission: the guard's rebalanceSwap selector", () => {
    expect(grant().permissions.calls).toEqual([{ to: GUARD, signature: toFunctionSelector("rebalanceSwap(bytes,uint256,uint256,uint256)") }]);
    expect(grant().permissions.spend).toEqual(caps);
    expect(grant().expiry).toBe(2_000_000_000);
  });

  it("equals the descriptor executeOrders rebuilds from the stored caps", () => {
    expect(grant().permissions).toEqual(sessionPermissions(GUARD, capsFromJson(JSON.parse(JSON.stringify(capsToJson(caps))))));
  });

  it("carries the session public key only: the signer cannot sign", async () => {
    const s = grant().sessionSigner!;
    expect([s.type, s.address, s.publicKey]).toEqual(["privateKey", ACCT.address, ACCT.publicKey]);
    expect(Object.keys(s)).not.toContain("_privateKey");
    await expect(s.signDigest(`0x${"00".repeat(32)}`)).rejects.toThrow();
  });

  it("refuses a public key that does not belong to the address", () => {
    expect(() => buildSessionGrant({ sessionAddress: GUARD, sessionPublicKey: ACCT.publicKey, guard: GUARD, caps, expiry: 1 })).toThrow();
  });
});

describe("owner call builders", () => {
  it("buildOnboardingCalls = approve(guard, max) per token + setLimits(x, 24), tagged", () => {
    const calls = buildOnboardingCalls({ guard: GUARD, tokens: TOKENS3, maxNotionalPerDayUsdt: 50_000_000n });
    expect(calls.map((c) => c.to)).toEqual([...TOKENS3, GUARD]);
    for (const c of calls.slice(0, 3)) expect(dec(erc20Abi, c.data)).toMatchObject({ functionName: "approve", args: [GUARD, maxUint256] });
    expect(dec(guardAbi, calls[3].data)).toMatchObject({ functionName: "setLimits", args: [50_000_000n, 24] });
    expectTagged(calls);
  });

  it("buildSetupCalls = clear v1 approvals, approve(guard, max) per token, setLimits, narrow, tagged once", () => {
    const W = "0x1111111111111111111111111111111111111111";
    const calls = buildSetupCalls({ wallet: W, guard: GUARD, tokens: [TOKENS.USDT.address, TOKENS.WBTC.address], maxNotionalPerDayUsdt: 5_000_000n,
      sessionPublicKey: privateKeyToAccount(("0x" + "22".repeat(32)) as Hex).publicKey, clearV1: [TOKENS.XAUT0.address] });
    expect(calls.map((c) => c.to)).toEqual([TOKENS.XAUT0.address, TOKENS.USDT.address, TOKENS.WBTC.address, GUARD, W]);
    expect(dec(erc20Abi, calls[0].data).args).toEqual([GUARD_V1, 0n]);
    expect(dec(erc20Abi, calls[1].data).args).toEqual([GUARD, maxUint256]);
    expect(dec(guardAbi, calls[3].data)).toMatchObject({ functionName: "setLimits", args: [5_000_000n, 24] });
    expectTagged(calls);
    expect(calls.slice(0, -1).every((c) => !c.data!.toLowerCase().endsWith(TAG))).toBe(true);
    // Nothing outstanding but the narrowing: one call.
    expect(buildSetupCalls({ wallet: W, guard: GUARD, tokens: [], sessionPublicKey: privateKeyToAccount(("0x" + "22".repeat(32)) as Hex).publicKey }).map((c) => c.to)).toEqual([W]);
  });
  it("buildStopCalls approves 0 per token", () => {
    const calls = buildStopCalls({ guard: GUARD, tokens: TOKENS3 });
    expect(calls.map((c) => c.to)).toEqual(TOKENS3);
    for (const c of calls) expect(dec(erc20Abi, c.data)).toMatchObject({ functionName: "approve", args: [GUARD, 0n] });
    expectTagged(calls);
  });

  it("buildWithdrawCalls = guard sells, then USDT.transfer(checksummed to, amount)", () => {
    const sell = { path: "0xabcd" as Hex, amountIn: 5n, minOut: 4n, deadline: 9n };
    const to = "0x52908400098527886e0f7030069857d2e4169ee7"; // lowercase in, checksummed out
    const calls = buildWithdrawCalls({ guard: GUARD, sells: [sell], usdt: TOKENS.USDT.address, to, amountRaw: 7_000_000n });
    expect(calls.map((c) => c.to)).toEqual([GUARD, TOKENS.USDT.address]);
    expect(dec(guardAbi, calls[0].data)).toMatchObject({ functionName: "rebalanceSwap", args: ["0xabcd", 5n, 4n, 9n] });
    expect(dec(erc20Abi, calls[1].data)).toMatchObject({ functionName: "transfer", args: ["0x52908400098527886E0F7030069857D2E4169EE7", 7_000_000n] });
    expectTagged(calls);
    expect(() => buildWithdrawCalls({ guard: GUARD, sells: [], usdt: TOKENS.USDT.address, to: "0x1234", amountRaw: 1n })).toThrow();
    expect(() => buildWithdrawCalls({ guard: GUARD, sells: [], usdt: TOKENS.USDT.address, to, amountRaw: 0n })).toThrow();
  });

  it("buildSendCalls = one token.transfer(checksummed to, amount), tagged; no guard involved", () => {
    const to = "0x52908400098527886e0f7030069857d2e4169ee7";
    const calls = buildSendCalls({ token: TOKENS.XAUT0.address, to, amountRaw: 2_000n });
    expect(calls.map((c) => c.to)).toEqual([TOKENS.XAUT0.address]);
    expect(dec(erc20Abi, calls[0].data)).toMatchObject({ functionName: "transfer", args: ["0x52908400098527886E0F7030069857D2E4169EE7", 2_000n] });
    expectTagged(calls);
    expect(() => buildSendCalls({ token: TOKENS.XAUT0.address, to, amountRaw: 0n })).toThrow();
  });

  it("buildLimitUpdateCalls = setLimits(x, 24), tagged", () => {
    const calls = buildLimitUpdateCalls({ guard: GUARD, maxNotionalPerDayUsdt: 80_000_000n });
    expect(calls).toHaveLength(1);
    expect(dec(guardAbi, calls[0].data)).toMatchObject({ functionName: "setLimits", args: [80_000_000n, 24] });
    expectTagged(calls);
  });

  it("buildSetupCalls narrowing = wallet self-call setCanExecute(session key, Orchestrator, anySelector, false), tagged", () => {
    const W = "0x1111111111111111111111111111111111111111";
    const calls = buildSetupCalls({ wallet: W, guard: GUARD, tokens: [], sessionPublicKey: ACCT.publicKey });
    expect(calls.map((c) => c.to)).toEqual([W]);
    const abi = parseAbi(["function setCanExecute(bytes32 keyHash, address target, bytes4 fnSel, bool can)"]);
    expect(decodeFunctionData({ abi, data: strip(calls[0].data) }).args)
      .toEqual([keyHashForSessionOrKey(ACCT.publicKey), ALTANA_ORCHESTRATOR, "0x32323232", false]);
    expectTagged(calls);
  });

  it("refuses to build an untagged batch without NEXT_PUBLIC_ATTRIBUTION_CODE", () => {
    vi.stubEnv("NEXT_PUBLIC_ATTRIBUTION_CODE", "");
    expect(() => buildStopCalls({ guard: GUARD, tokens: TOKENS3 })).toThrow(/attribution/);
  });
});
