import { formatUnits } from "viem";
import { CELO_KEEP_FLOOR } from "@/lib/config";

/** CELO amounts derived from Altana's live KeyStore registration fee ($0.50 per key, charged in CELO). Raw wei. */
export type CeloNeeds = { feeWei: bigint; setupFeeWei: bigint; renewWei: bigint; setupWei: bigint; keepWei: bigint };
/** CeloNeeds as decimal strings, the form the APIs return. */
export type CeloFees = Record<keyof CeloNeeds, string>;

const ONE = 10n ** 18n;
const ceilWhole = (wei: bigint) => ((wei + ONE - 1n) / ONE) * ONE;

/**
 * Setup registers two keys (wallet + session) in the first grant; a renewal registers one. The SDK sends each at
 * fee × 110% (refunded excess); the proportional buffers cover that, gas, and price drift between gate and send.
 * The reserve covers one renewal after a further ~20% CELO drop, rounded to whole CELO so it does not move every
 * oracle round, and never falls below today's 10 CELO.
 */
export function celoNeeds(feeWei: bigint | null): CeloNeeds | null {
  if (feeWei === null) return null;
  const renewWei = (feeWei * 120n) / 100n;
  const keep = ceilWhole((renewWei * 125n) / 100n);
  return { feeWei, setupFeeWei: feeWei * 2n, renewWei, setupWei: (feeWei * 240n) / 100n, keepWei: keep > CELO_KEEP_FLOOR ? keep : CELO_KEEP_FLOOR };
}

/** The CELO the agent never sells: the reserve, or all of it when the fee is unknown (never sell CELO blind). */
export const keepOf = (needs: CeloNeeds | null, celoHeld: bigint): bigint => (needs ? needs.keepWei : celoHeld);

export const toCeloFees = (n: CeloNeeds | null): CeloFees | null =>
  n && { feeWei: `${n.feeWei}`, setupFeeWei: `${n.setupFeeWei}`, renewWei: `${n.renewWei}`, setupWei: `${n.setupWei}`, keepWei: `${n.keepWei}` };

export const fromCeloFees = (f: CeloFees | null | undefined): CeloNeeds | null =>
  f ? { feeWei: BigInt(f.feeWei), setupFeeWei: BigInt(f.setupFeeWei), renewWei: BigInt(f.renewWei), setupWei: BigInt(f.setupWei), keepWei: BigInt(f.keepWei) } : null;

/** One decimal, rounded up, so the amount shown is never below what is needed. */
export const celoText = (wei: bigint): string => (Math.ceil(Number(formatUnits(wei, 18)) * 10 - 1e-9) / 10).toFixed(1);
