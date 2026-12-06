export type AssetId = "USDT" | "XAUT0" | "WBTC" | "WETH" | "CELO";
export type Targets = Partial<Record<AssetId, number>>; // bps, sum 10000
export type PresetId = "defensive" | "balanced" | "growth";
type Addr = `0x${string}`;

/** The invested mix: every preset targets exactly these. */
export const ASSETS: AssetId[] = ["USDT", "XAUT0", "WBTC", "WETH"];
/** Every token the guard may move: the invested mix plus CELO, which is only ever sold (above CELO_KEEP). */
export const GUARD_TOKENS: AssetId[] = [...ASSETS, "CELO"];

export const PRESETS: Record<PresetId, Targets> = {
  defensive: { USDT: 6000, XAUT0: 2000, WBTC: 1000, WETH: 1000 },
  balanced: { USDT: 4000, XAUT0: 2500, WBTC: 2000, WETH: 1500 },
  growth: { USDT: 2500, XAUT0: 2500, WBTC: 3000, WETH: 2000 },
};

export const TOKENS: Record<AssetId | "USDC", { address: Addr; decimals: number }> = {
  USDT: { address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", decimals: 6 },
  USDC: { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", decimals: 6 },
  XAUT0: { address: "0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff", decimals: 6 },
  CELO: { address: "0x471EcE3750Da237f93B8E339c536989b8978a438", decimals: 18 },
  WBTC: { address: "0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d", decimals: 8 }, // Celo native bridge
  WETH: { address: "0xD221812de1BD094f35587EE8E174B07B6167D9Af", decimals: 18 }, // Celo native bridge
};

// RebalanceGuard v2 minNotional (GuardV2Config.sol): a sell whose USDT output is below it reverts the whole batch.
export const GUARD_MIN_NOTIONAL_USDT = 1_000_000n;
/** The lowest CELO reserve the agent keeps; the live reserve (lib/rebalance/fees.ts) follows Altana's fee above it. */
export const CELO_KEEP_FLOOR = 10n * 10n ** 18n;
/** Estimated CELO fee of one session grant (measured ~8.5 CELO); only used to preview the wallet after setup. */
export const GRANT_FEE_CELO = 85n * 10n ** 17n;
/** Extra daily CELO spend allowance on every session grant (relay fees). */
export const CELO_FEE_RESERVE = 10n ** 18n;

/** Guard v1 (USDT/XAUt0/CELO): wallets set up on it are moved to the current guard; only used to clear its approvals. */
export const GUARD_V1: Addr = "0x78316fE341703DFCE5028Bb58fE02903AeB80116";
export const V1_TOKENS: Addr[] = ["0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", "0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff", "0x471EcE3750Da237f93B8E339c536989b8978a438"];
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
  runningMinUsd: 20, // a running portfolio stops only under this (hysteresis below the $30 entry minimum)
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
  WBTC: {
    buy: { tokens: [TOKENS.USDT.address, TOKENS.WBTC.address], fees: [3000] },
    sell: { tokens: [TOKENS.WBTC.address, TOKENS.USDT.address], fees: [3000] },
  },
  WETH: {
    buy: { tokens: [TOKENS.USDT.address, TOKENS.WETH.address], fees: [100] },
    sell: { tokens: [TOKENS.WETH.address, TOKENS.USDT.address], fees: [100] },
  },
  CELO: {
    buy: { tokens: [TOKENS.USDT.address, TOKENS.CELO.address], fees: [100] },
    sell: { tokens: [TOKENS.CELO.address, TOKENS.USDT.address], fees: [100] },
  },
};
