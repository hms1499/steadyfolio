export type AssetId = "USDT" | "XAUT0" | "CELO";
export type Targets = Partial<Record<AssetId, number>>; // bps, sum 10000
export type PresetId = "defensive" | "balanced" | "growth";
type Addr = `0x${string}`;

// 3 = USDT/XAUT0/CELO; 2 = USDT/XAUT0 fallback.
export const ASSET_MODE: 3 | 2 = 3;

export function assetsFor(mode: 3 | 2): AssetId[] {
  return mode === 3 ? ["USDT", "XAUT0", "CELO"] : ["USDT", "XAUT0"];
}

const PRESETS_3: Record<PresetId, Targets> = {
  defensive: { USDT: 6000, XAUT0: 3000, CELO: 1000 },
  balanced: { USDT: 4000, XAUT0: 3000, CELO: 3000 },
  growth: { USDT: 3000, XAUT0: 4000, CELO: 3000 },
};
const PRESETS_2: Record<PresetId, Targets> = {
  defensive: { USDT: 7000, XAUT0: 3000 },
  balanced: { USDT: 5000, XAUT0: 5000 },
  growth: { USDT: 4000, XAUT0: 6000 },
};
export function presetsFor(mode: 3 | 2): Record<PresetId, Targets> {
  return mode === 3 ? PRESETS_3 : PRESETS_2;
}

export const ASSETS: AssetId[] = assetsFor(ASSET_MODE);
export const PRESETS: Record<PresetId, Targets> = presetsFor(ASSET_MODE);

export const TOKENS: Record<AssetId | "USDC", { address: Addr; decimals: number }> = {
  USDT: { address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", decimals: 6 },
  USDC: { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", decimals: 6 },
  XAUT0: { address: "0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff", decimals: 6 },
  CELO: { address: "0x471EcE3750Da237f93B8E339c536989b8978a438", decimals: 18 },
};

export const CELO_FEE_RESERVE = 10n ** 18n;
// The SDK (Porto 0.2.37) adds an any-selector permission on this target to every session grant; onboarding removes it.
export const ALTANA_ORCHESTRATOR: Addr = "0xAF140d0416A994Aebb3fA6212B16CE6700f09751";
export const ANY_SELECTOR = "0x32323232"; // Porto Call.anySelector
// Onboarding pays two Altana KeyStore registrations (wallet + session, ~8.45 CELO each, USD-priced; the wallet must
// hold ~9.3 CELO at each send) on top of the reserve (spike 2.1). shortcut: fixed CELO amount, use quoteGrantSession if CELO moves a lot.
export const ONBOARDING_CELO = 19n * 10n ** 18n;

export const RULES = {
  driftBps: 500,
  driftRelBps: 2500, // 5/25 rule: a holding is out of band past 5 points or a quarter of its target, whichever is smaller
  cooldownSec: 3600,
  retrySec: 3600,
  minPortfolioUsd: 30,
  minTradeUsdFloor: 2,
  relayFeeMultiplier: 20,
  slippageBps: 100,
  impactLimitBps: 50,
  maxHalvings: 3,
  sessionDays: 30,
  capShareBps: 5000,
  capBufferBps: 1000,
  maxSwapsPerDay: 24,
} as const;

/** Smallest order the agent sends (server env MIN_TRADE_USD, else the floor); the tick and the dashboard share it. */
export function minTradeUsd(): number {
  const n = Number(process.env.MIN_TRADE_USD);
  return Number.isFinite(n) && n > 0 ? n : RULES.minTradeUsdFloor;
}

type Route = { tokens: Addr[]; fees: number[] };
// Single direct hops, matching the on-chain guard allowlist.
export const ROUTES: Record<Exclude<AssetId, "USDT">, { buy: Route; sell: Route }> = {
  XAUT0: {
    buy: { tokens: [TOKENS.USDT.address, TOKENS.XAUT0.address], fees: [3000] },
    sell: { tokens: [TOKENS.XAUT0.address, TOKENS.USDT.address], fees: [3000] },
  },
  CELO: {
    buy: { tokens: [TOKENS.USDT.address, TOKENS.CELO.address], fees: [100] },
    sell: { tokens: [TOKENS.CELO.address, TOKENS.USDT.address], fees: [100] },
  },
};
