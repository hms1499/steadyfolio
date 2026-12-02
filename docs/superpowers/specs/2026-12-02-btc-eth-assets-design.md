# Steadyfolio v2 assets: BTC and ETH in every preset (design)

Status: approved by the user 2026-12-02. Hackathon timeline explicitly ignored (user decision). Extends `2026-11-27-celo-rebalance-agent-design.md`; everything not mentioned here stays as decided there.

## Intent

Users keep savings in dollar stablecoins. Today every preset mixes USDT, gold (XAUt0) and CELO. The user wants each of the three presets to hold BTC and ETH as well, so the portfolio is diversified across cash, gold and the two largest crypto assets. CELO adds risk without adding diversification, so it leaves the invested mix (user picked option B on 2026-12-02).

Retail demand is real: in PwC Strategy&'s 2026 survey of 2,500 retail investors, 68% held BTC and 41% held ETH.

## Goals

- Four invested assets in every preset: **USDT / gold (XAUt0) / BTC (WBTC) / ETH (WETH)**.
- Same trust model: funds never leave the user's wallet. The session key can only call `rebalanceSwap` on an immutable guard. Every transaction the app causes is tagged `celo_400e6a5862d6`.
- Wallets already running on guard v1 can move to the new mix from the dashboard.
- A wallet with the minimum deposit ($30) still rebalances every slice: the smallest is 10%, $3.

## Non-goals

- Depositing native BTC or ETH, or withdrawing WBTC/WETH to another chain. Users deposit USDT. The agent buys WBTC/WETH with it, and withdrawals still pay out in USDT.
- Custom weights or a fifth asset. CELO is no longer an invested asset.
- Bridging, other chains, x402.

## Anti-goals (failure even if it works)

- A guard whose pool allowlist an admin can change after deploy. Immutability is the product's core promise.
- Any session permission beyond `RebalanceGuard.rebalanceSwap`. Never let the session call Uniswap or a token directly.
- Market-timing or momentum logic. The agent keeps the chosen split; it never predicts prices.
- Copy that implies returns, or that WBTC/WETH are the native coins.
- The team funding any user wallet, including to pay for a migration.

## Facts this design rests on (read on-chain 2026-12-02)

| Token | Address | Decimals | USDT pool (Uniswap V3) | Pool reserves | Observation cardinality |
|---|---|---|---|---|---|
| WBTC "Wrapped BTC (Celo native bridge)" | `0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d` | 8 | 0.3% `0x57332c214E647063bB4c5A73e5A8b7bbA79Be1E4` | ~69.9k USDT + 2.22 WBTC | 3600 |
| WETH "Wrapped Ether (Celo native bridge)" | `0xD221812de1BD094f35587EE8E174B07B6167D9Af` | 18 | 0.01% `0xF55791AfBB35aD42984f18D6Fe3e1fF73D81900c` | ~44.8k USDT + 66.2 WETH | 3600 |
| XAUt0 (unchanged) | `0xaf37…47ff` | 6 | 0.3% `0xbb469A28…B4F9` | ~89.8k USDT + 31.3 XAUt0 | 1800 |
| CELO (sell-only, see below) | `0x471E…a438` | 18 | 0.01% `0x6cde5f5a…8Fac` | ~61.2k USDT + 1.79M CELO | 2000 |

Other facts:
- Total supply: 4.26 WBTC and 791 WETH on Celo.
- Other fee tiers are empty: WETH/USDT 0.05%, CELO 0.05%/0.3%/1%. WETH/USDT 0.3% is thin (~3k USDT).
- To re-check: call `getPool(USDT, token, fee)` on factory `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc`, then `balanceOf` on the pool and `slot0` for its cardinality.
- **Before deploy:** re-read reserves and cardinality, and identify the bridge contract behind both tokens (not yet verified).

`RebalanceGuard.sol` takes its portfolio tokens and hops in the constructor (`contracts/src/RebalanceGuard.sol:82-119`). The contract needs no code change; v2 is the same source deployed with new arguments.

## Approaches considered

1. **Guard v2: same contract, new constructor arguments** (chosen). Deploy once; it keeps every v1 guarantee (output to caller, TWAP band, daily limits, guardian pause-only). Cost: existing wallets must move to it.
2. Make the guard's allowlist admin-editable. Rejected: it breaks the immutability promise and turns an admin key into an attack surface.
3. Let the session call Uniswap directly for BTC/ETH. Rejected: a session could pick a recipient and withdraw funds.
4. Route BTC/ETH through guard v1. Impossible: v1 has no BTC/ETH hops.

## Decisions (approved by the user 2026-12-02 unless marked "builder's call")

### Presets (USDT / gold / BTC / ETH, bps)

| Preset | USDT | XAUt0 | WBTC | WETH | One-liner |
|---|---|---|---|---|---|
| Defensive | 6000 | 2000 | 1000 | 1000 | Mostly USDT, the smallest swings. |
| Balanced | 4000 | 2500 | 2000 | 1500 | A more even split. |
| Growth | 2500 | 2500 | 3000 | 2000 | More BTC and ETH, larger swings accepted. |

The 5/25 drift band (`bandBps`) applies unchanged. For example, WBTC/WETH 10% have a band of 2.5 points.

### Guard v2 constructor

- Unchanged: `router` SwapRouter02 `0x5615…abc4`, `factory`, `usdt`, `intermediate` USDC (no USDC hop), `guardian` (same guardian address), `twapWindow` 1800, `extraBandBps` 75, `minNotional` 1e6.
- `portfolioTokens`: USDT, XAUt0, WBTC, WETH, CELO.
- `hops`:
  - XAUt0/USDT 3000 `0xbb469A28…`
  - WBTC/USDT 3000 `0x57332c21…`
  - WETH/USDT 100 `0xF55791Af…`
  - CELO/USDT 100 `0x6cde5f5a…`
- Per-swap price band vs the 30-minute TWAP:
  - WBTC: 0.3% + 0.75% = 1.05%
  - WETH: 0.01% + 0.75% = 0.76%
  - Worst case for a leaked session key stays ≈ 0.5% of the portfolio per day.
- Deployed untagged with Foundry, like v1 (same exception, so source verification works), and verified on Celoscan.

### CELO

- CELO stays in the guard (CELO/USDT hop) **only so the agent can sell CELO above a kept amount into the mix**. The builder's wallet holds ~141 CELO.
- CELO is never bought by the agent and never counted in the invested total.
- **Kept CELO = 10 CELO (user decision 2026-12-02):** enough for one session renewal (~8.5 CELO fee, needs ~9.5 in the wallet at send time). It replaces the 1 CELO `CELO_FEE_RESERVE` in v2 mode.
  - Above 10 CELO, the excess is sold to USDT once it is worth at least `minTradeUsd`.
  - A fresh user keeps ~2 CELO after onboarding fees, so nothing is sold for them.

### Minimum portfolio

- `RULES.minPortfolioUsd` stays **30** (user decision 2026-12-02). The deposit gate checks the portfolio value, not USDT alone, so a v1 wallet holding gold can move.
- The CELO deposit stays ≥ 19, which pays for the two KeyStore registrations.
- Defensive moved from 60/25/10/5 to **60/20/10/10** so its smallest slice is $3 at $30, above the $2 minimum trade. Every slice in every preset is ≥ 10%.

### Moving existing v1 wallets

- `GUARD_ADDRESS` switches to v2. v1's address becomes a constant `GUARD_V1` in `lib/config.ts`, used only to clear old approvals.
- A wallet is **legacy** when its active session's `setup.guard` is not the current `GUARD_ADDRESS`. A session with no `setup` row counts as legacy (builder's call).
- What a legacy wallet sees:
  - The agent no longer trades it (v2 limits are unset, so the tick skips it with `guard_limits`).
  - The dashboard shows one banner: "A new mix with BTC and ETH is available. Move to it", plus Stop.
  - Withdraw-to-USDT is hidden for legacy wallets, because it routes through the current guard (builder's call). Only one legacy wallet exists, the builder's.
- **Move** = the existing Stop flow, then the existing onboarding from `/plan`:
  1. Pause; then revoke the v1 session.
  2. Zero the v1 approvals: `buildStopCalls({ guard: GUARD_V1, tokens: [USDT, XAUt0, CELO] })`.
  3. Mark the portfolio revoked; then `/plan` → `/approve` with guard v2. This means approve, limits and grant, plus narrowing, at ~8.5 CELO for the new grant.
  - The user pays the grant fee. The app tells them the amount before they start, and blocks if CELO < 9.5 (same check as renewal).

### Disclosures (UI copy, landing, README, registration file)

- Next to the existing XAUt0 note: "BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT."
- BTC and ETH swing much more than gold. The preset descriptions must say so.
- Still no promised returns.

## What changes in the code (for the plan)

- **`lib/config.ts`**
  - `AssetId` gains `WBTC`, `WETH`; `TOKENS`, `ROUTES` (direct hops above) and `PRESETS` change.
  - New `ASSET_MODE` value for the v2 set, so v1 configs stay testable; the 2-asset fallback can go.
  - `GUARD_V1`, kept CELO, `minPortfolioUsd`.
- **`lib/chain/reads.ts`**
  - `POOLS` adds the WBTC and WETH pools.
  - `readHoldings` reads CELO even though it is not an invested asset.
  - `readTwapPrices` also prices CELO (needed to value the excess sell).
- **`lib/rebalance/weights.ts`**
  - `investable` drops CELO from the invested set.
  - A separate helper returns CELO above the kept amount.
- **`lib/rebalance/plan.ts`**
  - Adds a CELO sell order for the excess, first among the sells; its proceeds fund buys like any other sell.
  - `usdToRaw` truncates to 6 dp: fine for WBTC at 8 decimals (1e-6 BTC is about $0.10), but the builder should confirm with a test.
- **`lib/agent/tick.ts`:** `recoverAttempt` accepts the new assets (today it throws on anything but XAUT0/CELO).
- **`lib/altana/client.ts` `capsFor`**
  - Daily spend caps for USDT, XAUt0, WBTC and WETH, at 55% of the portfolio value in that token.
  - A CELO cap equal to the excess at grant plus the existing fee allowance.
  - `buildOnboardingCalls` approves all five tokens.
- **Dashboard / onboarding / landing**
  - `ASSET_LABEL` and `ASSET_COLOR` gain Bitcoin and Ether. The builder picks colors inside the existing cream palette and always pairs them with a text label.
  - Legacy banner and Move flow; preset copy; disclosures; `/approve` "Can" text lists BTC and ETH.
- **Other places**
  - `contracts/script/Deploy.s.sol`: v2 arguments.
  - Fork tests in `contracts/test/CeloFork.t.sol`: buy and sell WBTC and WETH within the band, a reverted hop that is not on the allowlist, and CELO sell-only.
  - `app/agent-registration.json/route.ts` description; README; spec cross-reference.

## Verification before users touch it

1. `forge test` with the v2 constructor on a Celo fork. CELO paths are checked live, as before (forge cannot move CELO on a fork).
2. Vitest for presets, planner (excess CELO, 4-asset drift, $30 floor), caps, `recoverAttempt` and the legacy detection.
3. **Deploy guard v2 on mainnet.** Needs the user's explicit OK and a funded deployer.
4. **Live, tagged checks from a team-owned Altana wallet** (user's OK, user funds it): buy and sell WBTC, buy and sell WETH, one 4-leg batch, CELO excess sell, then a `verifyTx` on each.
5. **Move the builder's wallet (the first legacy wallet) through the dashboard flow** (user's OK; costs ~8.5 CELO). Confirm the first v2 rebalance is tagged.
6. **Production deploy** follows the usual clean export. Preview keeps `AGENT_PAUSED=true`.

## Already answered (self-review as the builder)

- **Spend caps with guard pulls:** they work as in v1. The guard pulls with `transferFrom` under the owner's approval, and v1 live checks passed with per-token caps.
- **Notional limit for BTC/ETH:** every hop touches USDT, so the guard's USDT notional accounting covers the new hops unchanged.
- **v1 approvals a user never clears:** they are harmless. v1 can only swap the wallet's own funds back to the same wallet, within limits the user set; the Move flow clears them anyway.

## Left to the builder

- Colors and exact copy, within the rules above.
- Test layout and helper names.
- Whether `ASSET_MODE` stays a switch or v1 constants move to a small legacy block.
- How the Move banner sequences the two passkey steps, reusing the existing Stop and onboarding code rather than new flows.
