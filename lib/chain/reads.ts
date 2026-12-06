import { erc20Abi, parseAbi, keccak256 } from "viem";
import { GUARD_TOKENS, RULES, TOKENS, type AssetId } from "@/lib/config";
import type { Holdings, Prices } from "@/lib/rebalance/weights";
import { publicClient } from "./client";
import { guardAbi } from "./guardAbi";

const TWAP_SECONDS = 1800;
const QUOTER = "0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8" as const;
const KEYSTORE = "0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c" as const;
const KEYSTORE_CONTROLLER = "0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6" as const; // @altananetwork/sdk CELO.keyStoreController
const POOLS = {
  XAUT0: "0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9",
  CELO: "0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac",
  WBTC: "0x57332c214E647063bB4c5A73e5A8b7bbA79Be1E4",
  WETH: "0xF55791AfBB35aD42984f18D6Fe3e1fF73D81900c",
} as const;

const poolAbi = parseAbi(["function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] spl)"]);
const quoterAbi = parseAbi([
  "function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)",
]);
// Altana's SDK does not export its KeyStore ABI (internal/keystore.js); this is the same isValidKey signature.
const keyStoreAbi = parseAbi(["function isValidKey(address user, bytes32 keyId) view returns (bool)"]);
const controllerAbi = parseAbi(["function getRegistrationFeeInWei() view returns (uint256)"]);

export class OracleUnavailableError extends Error {}

/** Altana's KeyStore registration fee for one key, in CELO wei ($0.50 through Chainlink CELO/USD; reverts on a stale feed). */
export function readRegistrationFee(): Promise<bigint> {
  return publicClient.readContract({ address: KEYSTORE_CONTROLLER, abi: controllerAbi, functionName: "getRegistrationFeeInWei" });
}

/** Price of the non-USDT token in USDT (whole tokens) from the mean tick; same rounding as OracleLibrary.consult. */
export function meanTick(tickCumDelta: bigint, seconds: number): number {
  const s = BigInt(seconds);
  let t = tickCumDelta / s;
  if (tickCumDelta < 0n && tickCumDelta % s !== 0n) t -= 1n; // round toward negative infinity
  return Number(t);
}

export function tickToUsdtPrice(tick: number, usdtIsToken0: boolean, decimals0: number, decimals1: number): number {
  const token1PerToken0 = 1.0001 ** tick * 10 ** (decimals0 - decimals1);
  return usdtIsToken0 ? 1 / token1PerToken0 : token1PerToken0;
}

export async function readHoldings(wallet: `0x${string}`): Promise<Holdings> {
  const res = await publicClient.multicall({
    allowFailure: false,
    contracts: GUARD_TOKENS.map((a) => ({ address: TOKENS[a].address, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) as const),
  });
  return Object.fromEntries(GUARD_TOKENS.map((a, i) => [a, res[i]])) as Holdings;
}

export async function readTwapPrices(): Promise<Prices> {
  const others = GUARD_TOKENS.filter((a): a is Exclude<AssetId, "USDT"> => a !== "USDT");
  let res;
  try {
    res = await publicClient.multicall({
      allowFailure: false,
      contracts: others.map((a) => ({ address: POOLS[a], abi: poolAbi, functionName: "observe", args: [[TWAP_SECONDS, 0]] }) as const),
    });
  } catch (e) {
    throw new OracleUnavailableError(`observe failed: ${(e as Error).message.split("\n")[0]}`);
  }
  const prices: Prices = { USDT: 1 };
  others.forEach((a, i) => {
    const [c] = res[i];
    const tick = meanTick(c[1] - c[0], TWAP_SECONDS);
    // Uniswap sorts token0 < token1 by address.
    const usdtIsToken0 = BigInt(TOKENS.USDT.address) < BigInt(TOKENS[a].address);
    const [d0, d1] = usdtIsToken0 ? [TOKENS.USDT.decimals, TOKENS[a].decimals] : [TOKENS[a].decimals, TOKENS.USDT.decimals];
    const price = tickToUsdtPrice(tick, usdtIsToken0, d0, d1);
    if (!Number.isFinite(price) || price <= 0) throw new OracleUnavailableError(`bad TWAP price for ${a}: ${price}`);
    prices[a] = price;
  });
  return prices;
}

export async function readGuardLimits(wallet: `0x${string}`) {
  const guard = process.env.GUARD_ADDRESS as `0x${string}` | undefined;
  if (!guard) throw new Error("GUARD_ADDRESS not set");
  // limitsOf already applies pending promotion and day rollover on-chain.
  const [maxN, maxS, usedN, usedS] = await publicClient.readContract({ address: guard, abi: guardAbi, functionName: "limitsOf", args: [wallet] });
  return {
    remainingNotionalUsd: Number(maxN > usedN ? maxN - usedN : 0n) / 1e6,
    swapsLeft: Math.max(0, maxS - usedS),
    limitsSet: maxN > 0n,
    dailyNotionalUsd: Number(maxN) / 1e6,
    maxSwaps: maxS,
  };
}

/** Onboarding approves maxUint256; some tokens count it down on use, so "unlimited" is a threshold, not equality. */
export const UNLIMITED = 2n ** 128n;
export type Approval = { asset: AssetId; raw: string; unlimited: boolean };

export function toApprovals(assets: AssetId[], results: { status: "success" | "failure"; result?: bigint }[]): Approval[] | null {
  if (results.some((r) => r.status !== "success")) return null;
  return assets.map((asset, i) => { const raw = results[i].result!; return { asset, raw: raw.toString(), unlimited: raw >= UNLIMITED }; });
}

/** What the guard may move for this wallet (the tokens a stop batch would clear); null when the read fails. */
export async function readAllowances(wallet: `0x${string}`, guard: `0x${string}`, assets: AssetId[]): Promise<Approval[] | null> {
  try {
    const res = await publicClient.multicall({
      allowFailure: true,
      contracts: assets.map((a) => ({ address: TOKENS[a].address, abi: erc20Abi, functionName: "allowance", args: [wallet, guard] }) as const),
    });
    return toApprovals(assets, res);
  } catch {
    return null;
  }
}

/** KeyStore keyId of a session: keccak256 of its 65-byte uncompressed (0x04...) public key, per the Altana SDK. */
export function sessionKeyId(publicKey: `0x${string}`): `0x${string}` {
  if (publicKey.length !== 132) throw new Error("sessionKeyId: expected a 65-byte uncompressed public key");
  return keccak256(publicKey);
}

export async function isSessionValid(wallet: `0x${string}`, keyId: `0x${string}`, blockNumber?: bigint): Promise<boolean> {
  if (keyId.length !== 66) throw new Error("isSessionValid: keyId must be 32 bytes");
  return publicClient.readContract({ address: KEYSTORE, abi: keyStoreAbi, functionName: "isValidKey", args: [wallet, keyId], blockNumber });
}

export async function quoteExactInput(path: `0x${string}`, amountIn: bigint): Promise<bigint> {
  const { result } = await publicClient.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: "quoteExactInput", args: [path, amountIn] });
  return result[0];
}

export async function sizeByImpact(
  path: `0x${string}`,
  amountIn: bigint,
  twapOut: (a: bigint) => bigint,
  quoteFn: (path: `0x${string}`, a: bigint) => Promise<bigint> = quoteExactInput,
): Promise<{ amountIn: bigint; quote: bigint; withinLimit: boolean }> {
  const within = (a: bigint, q: bigint) => {
    const ref = twapOut(a);
    return ref <= 0n || Number(((ref - q) * 10000n) / ref) <= RULES.impactLimitBps;
  };
  let a = amountIn;
  let quote = await quoteFn(path, a);
  for (let i = 0; i < RULES.maxHalvings && !within(a, quote) && a / 2n > 0n; i++) {
    a /= 2n;
    quote = await quoteFn(path, a);
  }
  return { amountIn: a, quote, withinLimit: within(a, quote) };
}
