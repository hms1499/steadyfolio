# Steadyfolio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a real mainnet MVP where an agent rebalances a USDT / XAUt0 / CELO preset portfolio inside each user's own Altana passkey wallet, through a non-custodial guard contract, with ERC-8021-tagged transactions.

**Architecture:** Next.js app on Vercel (UI + API routes) with Neon Postgres. `/api/tick`, called every 15 minutes by GitHub Actions cron (plus cron-job.org), plans rebalances with pure TypeScript and executes them as one Altana `execute` per wallet using a server-held, sealed session key. The session may only call `RebalanceGuard.rebalanceSwap`, which pins the recipient, restricts paths, checks a fee-aware TWAP band, and enforces per-wallet daily limits; a guardian can only pause.

**Tech Stack:** see spec §8.

**Spec:** `docs/superpowers/specs/2026-11-27-celo-rebalance-agent-design.md` (rev. 2)

## Global Constraints

- Celo mainnet only (chain id `42220`). No real transaction before Task 1.1 (enrollment) is done.
- Every Altana `execute` (agent and owner) passes `appCode = ATTRIBUTION_CODE`.
- Session permission is exactly `[{to: GUARD_ADDRESS, signature: 'rebalanceSwap(bytes,uint256,uint256,uint256)'}]`. Never grant `approve`, `transfer` or `setLimits` to a session.
- Session secrets: generated server-side, sealed with AES-256-GCM (`SESSION_ENC_KEY`), never logged, never returned by an API, never stored in the browser, deleted on revoke/invalid/expiry.
- Team never sends funds or CELO to user wallets (unless organizers confirm otherwise in Task 2.4).
- Rules (spec §5): drift 500 bps absolute; tick 15 min; cooldown 3600 s; retry after failure ≥ 3600 s; min portfolio 30 USD (excluding fee reserve); min trade `max(2, 20 × relayFeeUsd)` USD; `minOut` = quote × 9900 / 10000; quote-impact limit 50 bps (halve ≤ 3 times); CELO fee reserve 1 CELO; session 30 days; caps = 50% of portfolio value per token + 1000 bps buffer, plus a CELO fee cap; guard `maxSwapsPerDay` 24, `maxNotionalPerDay` = 50% of portfolio value (USDT units); TWAP window 1800 s; guard band Σ hop fee bps + 75; limit increases delayed 86400 s.
- Presets (USDT/XAUt0/CELO bps): defensive 6000/3000/1000, balanced 4000/3000/3000, growth 3000/4000/3000. 2-asset fallback (USDT/XAUt0): 7000/3000, 5000/5000, 4000/6000.
- Every swap path: 1–2 hops, starts or ends in USDT, USDC only as intermediate.
- UI copy in English (global audience); state that XAUt0 tracks world gold, not physical or local gold (e.g. SJC); no return promises. Code, comments, docs, commits in English.
- Next.js: read the relevant page in `node_modules/next/dist/docs/` before writing Next.js code.

## Review Focus

1. **Transient guard revert** (`PriceDeviation`, `OLD`, `DailyNotionalExceeded`, `spend_limit_exceeded`) must leave the session active and schedule a retry ≥ 1 h later; only `isValidKey == false` / `call_not_permitted` / expiry invalidates. Tests in 7.1 and 7.2.
2. **Value below 30 USD** after an outside withdrawal → skip `below_minimum`, no trade. Test in 4.3.
3. **Overlapping ticks or a crashed tick** → per-portfolio lock and unresolved `pending` trade both prevent a second send. Tests in 6.2 and 7.2.
4. **CELO fee reserve** → planner never sells the reserve; in 2-asset mode all CELO is reserve. Test in 4.2/4.3.
5. **Mixed decimals** (USDT 6, CELO 18, XAUt0 per Task 2.2) in weights and in guard TWAP quotes for both directions of every path. Tests in 4.2 and 3.3.

## Task order and parallel tracks

```
Task 1 ─┬─ Track A (chain): 2 → 3 (guard) ─────────────┐
        ├─ Track B (logic): 4 → 5 (against fakes/RPC) ──┼─ 7 (agent) ─┐
        └─ Track C (app):   6 → 8 ─────────────────────┘             ├─ 10 (UI) → 12 (pilot)
                                                         9 (alerts) ─┘   11 (deliverables) in parallel with 12
Task 13 (post-MVP) only after 12 has real users.
```
Priority: get onboarding (10.1–10.4) and one working tick live before anything else so real users can start by ~2 Dec.

---

## File Structure

```
/                         Next.js app root
├─ app/
│  ├─ page.tsx, deposit/page.tsx, plan/page.tsx, approve/page.tsx, dashboard/page.tsx   (Task 10)
│  ├─ agent-registration.json/route.ts                                                  (11.1)
│  └─ api/ session-key/route.ts, session-key/activate/route.ts, portfolio/route.ts,
│         holdings/route.ts, tick/route.ts                                              (7, 8)
├─ lib/
│  ├─ config.ts                    addresses, assets, presets, RULES, routes (4.1)
│  ├─ rebalance/weights.ts         valuation, weights, drift (4.2)
│  ├─ rebalance/plan.ts            planRebalance, fundBuys, planWithdrawToUsdt (4.3, 4.4)
│  ├─ chain/client.ts, chain/path.ts, chain/reads.ts   (5)
│  ├─ crypto/sealed.ts, auth.ts    (6.1, 6.3)
│  ├─ db/schema.ts, db/repo.ts     (6.2)
│  ├─ altana/server.ts             executeOrders + error classification (7.1)
│  ├─ altana/client.ts             onboarding / grant / stop / withdraw builders (8.3)
│  ├─ agent/tick.ts                runTick (7.2)
│  └─ notify/messages.ts, notify/alert.ts   (9)
├─ contracts/ src/RebalanceGuard.sol, test/RebalanceGuard.t.sol, script/PrepareOracles.s.sol, script/Deploy.s.sol
├─ scripts/ verify/pools.ts, verify/altana.ts, register-agent.ts
├─ tests/                          Vitest, mirrors lib/
├─ docs/verification-results.md
├─ .github/workflows/tick.yml
└─ README.md
```

---

## Task 1: Project setup and enrollment

**Files:** `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `.gitignore`, `contracts/foundry.toml`, `README.md` (stub)

**Interfaces — produces env names:** `CELO_RPC_URL`, `DATABASE_URL`, `SESSION_ENC_KEY` (base64, 32 bytes), `TICK_SECRET`, `AUTH_SECRET`, `ATTRIBUTION_CODE`, `GUARD_ADDRESS`, `AGENT_PAUSED`, `TEAM_TELEGRAM_BOT_TOKEN`, `TEAM_TELEGRAM_CHAT_ID`, `AGENT_OWNER_KEY` and `GUARDIAN_KEY` (local only, never on Vercel).

#### 1.1 Enrollment (user action)
- [ ] **Step 1:** Enroll at loops.house; record the ERC-8021 tag code and the declared entry wallet.
- [ ] **Step 2:** Create a public GitHub repo and link it in the entry. Expected: tag code known; repo resolves publicly.

#### 1.2 Scaffold
- [ ] **Step 1:** `git init`; scaffold Next.js (TypeScript, App Router, Tailwind) non-interactively; add `viem @altananetwork/sdk @celo/attribution-tags drizzle-orm @neondatabase/serverless`, dev `vitest drizzle-kit tsx`.
- [ ] **Step 2:** `forge init contracts --no-git`; add OpenZeppelin and Uniswap v3-core / v3-periphery `0.8` branches.
- [ ] **Step 3:** `.env.example` with the names above; `.gitignore` ignores `.env*` except `.env.example`.
- [ ] **Step 4:** Run `npm run build`, `npx vitest run --passWithNoTests`, `cd contracts && forge build`. Expected: all succeed.
- [ ] **Step 5:** Commit (include `docs/superpowers/`) and push — `chore: scaffold Next.js app, Vitest and Foundry`.

---

## Task 2: Verification spikes (spec §7)

Spikes, no TDD. Each subtask appends to `docs/verification-results.md`, which Tasks 3, 4.1, 7.1, 8 consume.

**Interfaces — produces (in `docs/verification-results.md`):** XAUt0 address + decimals; per pool (XAUt0/USDT, CELO/USDC, USDC/USDT): address, fee, `observe([1800,0])` ok?, cardinality; $50 impact for USDT→CELO and USDT→XAUt0; **asset decision** (3 or 2 assets); Altana: exact SDK calls for passkey wallet, grant to external address (yes/no), batch `execute`, revoke; Face ID prompts per onboarding; `feeToken: USDT` (yes/no); reverted calls charged (yes/no); relay fee USD; registration fee; first-action CELO; CELO fork behaviour; organizer answers; exchange support.

#### 2.1 Altana end-to-end (user present, small funds, after 1.1) — highest priority, decides 8.1
- [ ] **Step 1:** `scripts/verify/altana.ts` (+ throwaway page if passkeys need a browser): create a passkey wallet; `generatePrivateKey()` outside it; grant a session to that address with `[{to: SwapRouter02, signature: exactInputSingle}]`, 1 h expiry, tiny USDT + CELO caps.
- [ ] **Step 2:** One owner `execute` with `calls: [approve(router, 1 USDT), <dummy no-op>]` to count Face ID prompts for a batch; try `feeToken: USDT`.
- [ ] **Step 3:** With the session key, `execute` a $0.10 USDT→XAUt0 swap with `appCode`. Expected: CONFIRMED; `verifyTx` returns the code. Record fee.
- [ ] **Step 4:** With the session key, try `USDT.transfer`. Expected: `call_not_permitted`. Then a swap with `amountOutMinimum` impossible → record whether a fee was charged.
- [ ] **Step 5:** Revoke; a further `execute` fails. Record codes and exact SDK signatures.
- [ ] **Step 6:** If Step 1 cannot grant to an external address, record it → Task 8.1 uses the spec §6.1 fallback.
- [ ] **Step 7:** Commit — `chore: verify Altana session, batching, tag and revoke`.

#### 2.2 Pools and tokens (read-only)
- [ ] **Step 1:** `scripts/verify/pools.ts`: XAUt0 `decimals()`; for each pair find pools via factory `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc` `getPool` over fees 100/500/3000; print balances, cardinality, whether `observe([1800,0])` succeeds; QuoterV2 `0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8` $50 quotes and impact.
- [ ] **Step 2:** Run `npx tsx scripts/verify/pools.ts`. Expected: values printed.
- [ ] **Step 3:** CELO impact > 1% → 2-asset fallback. Record decision. Commit — `chore: verify pools and asset decision`.

#### 2.3 Foundry CELO fork spike
- [ ] **Step 1:** Minimal fork test: `vm.deal(addr, 10 ether)`, `IERC20(CELO).approve` + `transferFrom` from another address. Run `forge test --fork-url $CELO_RPC_URL`.
- [ ] **Step 2:** Record pass/fail. If fail, Task 3 covers CELO paths with the live checks in 3.6 instead of fork tests. Commit.

#### 2.4 Organizer and exchange questions (user action)
- [ ] **Step 1:** In t.me/celoagenthackathons ask: (a) does app-sponsored first-action gas keep a wallet "independent"; (b) the entry has ONE "Agent wallet" field ("the public address your agent sends its transactions from") — our agent acts from many users' Altana wallets under session keys; confirm that the team's own Altana wallet as the entry's agent wallet (ERC-8004 registered from it) plus tagged txs from user wallets is counted correctly. Record answers.
- [ ] **Step 2:** Check the major global exchanges (e.g. Binance, OKX, Bybit, Coinbase) for USDT and CELO withdrawals on the Celo network. Record.

---

## Task 3: RebalanceGuard contract

**Files:** `contracts/src/RebalanceGuard.sol`, `contracts/test/RebalanceGuard.t.sol`, `contracts/script/PrepareOracles.s.sol`, `contracts/script/Deploy.s.sol`

**Interfaces:**
- Consumes: asset decision, pools, fees, decimals (2.2); CELO fork result (2.3).
- Produces (ABI used by 7.1, 8.3):
```solidity
struct Hop { address tokenA; address tokenB; uint24 fee; address pool; }
constructor(address router, address factory, address usdt, address intermediate /*USDC*/, address[] memory portfolioTokens, Hop[] memory hops, address guardian, uint32 twapWindow /*1800*/, uint16 extraBandBps /*75*/, uint256 minNotional /*1e6*/)
function rebalanceSwap(bytes calldata path, uint256 amountIn, uint256 minOut, uint256 deadline) external returns (uint256 amountOut)
function setLimits(uint256 maxNotionalPerDay, uint16 maxSwapsPerDay) external
function limitsOf(address wallet) external view returns (uint256 maxNotionalPerDay, uint16 maxSwapsPerDay, uint256 usedNotionalToday, uint16 swapsToday, uint256 pendingMaxNotional, uint16 pendingMaxSwaps, uint64 pendingEffectiveAt)
function pause() external; function unpause() external;   // guardian only
event RebalanceSwap(address indexed wallet, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut, uint256 notionalUsdt);
event LimitsSet(address indexed wallet, uint256 maxNotionalPerDay, uint16 maxSwapsPerDay, uint64 effectiveAt);
error BadPath(); error HopNotAllowed(address a, address b, uint24 fee); error Expired(); error BelowMinNotional();
error PriceDeviation(uint256 expectedOut, uint256 actualOut); error LimitsNotSet(); error DailyNotionalExceeded(uint256 used, uint256 max);
error DailySwapsExceeded(); error Paused(); error NotGuardian(); error PoolMismatch();
```
- Semantics per spec §6.2. Path rule failures (hop count, length, endpoints, tokenIn == tokenOut, USDC as endpoint, no USDT endpoint) all revert `BadPath`.

Tests are fork tests: `forge test --fork-url $CELO_RPC_URL`; use `deal` for USDT/XAUt0 and `vm.deal` for CELO (or skip CELO fork tests per 2.3).

#### 3.1 Constructor and path rules
- [ ] **Step 1: Failing tests:** `test_Constructor_RevertsOnPoolMismatch` (hop.pool ≠ factory.getPool); `test_RevertsWhen_ThreeHops`, `test_RevertsWhen_SameTokenInOut` (USDT→XAUt0→USDT), `test_RevertsWhen_UsdcIsEndpoint` (USDT→USDC), `test_RevertsWhen_NoUsdtEndpoint`, `test_RevertsWhen_HopNotAllowed` (wrong fee tier), `test_RevertsWhen_BadPathLength`, `test_RevertsWhen_Expired`, `test_RevertsWhen_LimitsNotSet`.
- [ ] **Step 2:** Run `forge test --match-contract RebalanceGuardTest`. Expected: FAIL.
- [ ] **Step 3:** Implement constructor checks and path decoding/validation.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat(guard): constructor checks and path rules`.

#### 3.2 Swap with pinned recipient
- [ ] **Step 1: Failing tests:** `test_UsdtToXaut0_OutputToCaller` (caller XAUt0 up; guard holds 0 of every token; router allowance back to 0), `test_Xaut0ToUsdt`, `test_UsdtToCelo_ViaUsdc`, `test_CeloToUsdt_ViaUsdc`, `test_RevertsWhen_MinOutNotMet`, `test_RevertsWhen_BelowMinNotional`, `test_EmitsRebalanceSwap_WithNotional`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with SafeERC20 `safeTransferFrom`, `forceApprove(router, amountIn)`, `exactInput{recipient: msg.sender, amountOutMinimum: minOut}`, reset approval, `nonReentrant`.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat(guard): swap with recipient pinned to caller`.

#### 3.3 Fee-aware TWAP band
- [ ] **Step 1: Failing tests:** for each of the four paths in 3.2, `expectedOut` (exposed via an internal-function test harness) is within Σ fees + 10 bps of the QuoterV2 quote (covers token ordering and 6/18 decimals); `test_RevertsWhen_SpotPushedBeyondBand` (a large same-block swap moves XAUt0/USDT spot > band, then `rebalanceSwap` reverts `PriceDeviation`); `test_AllowsTradeWithinBand`; `test_ExpectedOutComputedBeforeSwap` (pool with cardinality 1: guard swap still succeeds when it is the first swap in the block).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement: before the swap, chain `OracleLibrary.consult(pool, twapWindow)` + `getQuoteAtTick` per hop (SafeCast to `uint128` between hops); after the swap require `amountOut * 10000 >= expectedOut * (10000 - (Σ fee/100 + extraBandBps))`.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat(guard): fee-aware TWAP band`.

#### 3.4 Per-wallet limits
- [ ] **Step 1: Failing tests:** `test_FirstSetLimits_Immediate`; `test_DecreaseLimits_Immediate`; `test_IncreaseLimits_DelayedOneDay` (before 86400 s old limits apply; after, new ones); `test_RevertsWhen_DailyNotionalExceeded`; `test_RevertsWhen_DailySwapsExceeded` (25th swap with max 24); `test_CountersResetNextDay` (`vm.warp` +1 day); `test_TwoSwapsSameBlockAllowed` (sell then buy in one tx-batch, no interval rule); `test_LimitsArePerWallet`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `setLimits`, `limitsOf`, pending-limit promotion on read/use, counters.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat(guard): per-wallet daily notional and swap limits`.

#### 3.5 Guardian pause
- [ ] **Step 1: Failing tests:** `test_GuardianCanPauseAndUnpause`; `test_RevertsWhen_Paused`; `test_NonGuardianCannotPause`; `test_GuardianHasNoOtherPowers` (guardian calling `rebalanceSwap`/`setLimits` only affects the guardian's own wallet state).
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run full suite. Expected: all PASS. Commit — `feat(guard): guardian pause`.

#### 3.6 Oracles, deploy, live negative checks
- [ ] **Step 1:** `PrepareOracles.s.sol`: for each allowlisted pool with cardinality < 150, call `increaseObservationCardinalityNext(150)`. Run on mainnet. Expected: later `observe([1800,0])` succeeds for every pool (re-check with `scripts/verify/pools.ts`; allow > 30 min of swaps to fill history).
- [ ] **Step 2:** `Deploy.s.sol` with router `0x5615CDAb10dc425a742d643d949a7F474C01abc4`, factory `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc`, USDT `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`, USDC `0xcebA9300f2b948710d2653dD7B07f33A8B32118C`, guardian = address of `GUARDIAN_KEY`, constants above. Deploy, verify on celoscan, set `GUARD_ADDRESS`.
- [ ] **Step 3:** Live with the 2.1 test wallet: owner batch `approve(guard, max)` per token + `setLimits(5e6, 24)`; session granted only the guard selector; session `execute` a $0.50 USDT→XAUt0 swap with `appCode` → CONFIRMED, tag verified on this guard path. Then with the session try `guard.setLimits` and `USDT.approve` → both `call_not_permitted`. Record whether the spend cap dropped after the guard's `transferFrom`.
- [ ] **Step 4:** If 2.3 failed, run one live $0.50 USDT→CELO and CELO→USDT swap through the guard. Commit — `feat(guard): oracle prep, mainnet deploy and live checks`.

---

## Task 4: Rebalance logic (pure TypeScript)

**Files:** `lib/config.ts`, `lib/rebalance/weights.ts`, `lib/rebalance/plan.ts`; tests `tests/rebalance/*.test.ts`

**Interfaces (produced):**
```ts
// lib/config.ts
export type AssetId = 'USDT' | 'XAUT0' | 'CELO'                 // portfolio assets; CELO absent from ASSETS in 2-asset mode
export type Targets = Partial<Record<AssetId, number>>           // bps, sum 10000
export type PresetId = 'defensive' | 'balanced' | 'growth'
export const ASSETS: AssetId[]
export const TOKENS: Record<AssetId | 'USDC', { address: `0x${string}`; decimals: number }>
export const PRESETS: Record<PresetId, Targets>
export const CELO_FEE_RESERVE: bigint                            // 1e18
export const RULES: { driftBps: 500; cooldownSec: 3600; retrySec: 3600; minPortfolioUsd: 30; minTradeUsdFloor: 2; relayFeeMultiplier: 20;
  slippageBps: 100; impactLimitBps: 50; maxHalvings: 3; sessionDays: 30; capShareBps: 5000; capBufferBps: 1000; maxSwapsPerDay: 24 }
export const ROUTES: Record<Exclude<AssetId,'USDT'>, { buy: { tokens: `0x${string}`[]; fees: number[] }; sell: { tokens: `0x${string}`[]; fees: number[] } }>
// lib/rebalance/weights.ts
export type Holdings = Partial<Record<AssetId, bigint>>          // raw units
export type Prices = Partial<Record<AssetId, number>>            // USD per whole token, USDT = 1
export function investable(h: Holdings): Holdings                // subtracts CELO_FEE_RESERVE (floor 0); drops CELO entirely in 2-asset mode
export function valuesUsd(h: Holdings, p: Prices): Partial<Record<AssetId, number>>
export function totalUsd(h: Holdings, p: Prices): number
export function weightsBps(h: Holdings, p: Prices): Partial<Record<AssetId, number>>
export function maxDriftBps(w: Partial<Record<AssetId, number>>, t: Targets): number
// lib/rebalance/plan.ts
export type Order = { asset: Exclude<AssetId,'USDT'>; side: 'buy' | 'sell'; amountIn: bigint; usd: number }
export type SkipReason = 'below_minimum' | 'cooldown' | 'in_band' | 'orders_too_small' | 'no_notional_left'
export type Plan = { action: 'skip'; reason: SkipReason } | { action: 'trade'; reason: 'initial' | 'drift'; orders: Order[] }
export function planRebalance(i: { holdings: Holdings; prices: Prices; targets: Targets; lastRebalanceAt: Date | null; now: Date;
  remainingNotionalUsd: number; minTradeUsd: number }): Plan       // holdings already investable()
export function fundBuys(buys: Order[], usdtAvailableRaw: bigint): Order[]   // scales buys down proportionally to available USDT
export function planWithdrawToUsdt(i: { holdings: Holdings; prices: Prices; targets: Targets; usd: number }): { sells: Order[]; transferUsdtRaw: bigint }
```

#### 4.1 Config
- [ ] **Step 1: Failing tests:** every preset sums to 10000; CELO ≤ 3000 and every asset ≥ 1000 in all presets; in 2-asset mode `ASSETS` excludes CELO and presets match the fallback values.
- [ ] **Step 2:** Run `npx vitest run tests/rebalance`. Expected: FAIL.
- [ ] **Step 3:** Implement `lib/config.ts` from Global Constraints + Task 2.2 (CELO ERC-20 `0x471EcE3750Da237f93B8E339c536989b8978a438`).
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat: asset config and presets`.

#### 4.2 Valuation, fee reserve, drift
- [ ] **Step 1: Failing tests:** `investable` subtracts exactly 1 CELO and floors at 0 (Review Focus 4); `weightsBps` for USDT `40_000000n`, CELO `(491.803278688524590163 + 1) e18` at $0.061, XAUt0 worth $30 at its decimals → ≈ 4000/3000/3000 ±1 (Review Focus 5); `maxDriftBps` returns the largest absolute difference; empty holdings total 0.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement with `formatUnits`. **Step 4:** Run. Expected: PASS. Commit — `feat: valuation, fee reserve and drift`.

#### 4.3 Planning
- [ ] **Step 1: Failing tests:**
  - `below_minimum` when investable total < 30 USD (Review Focus 2).
  - `initial` when `lastRebalanceAt` is null: $100 all USDT, balanced → buys XAUT0 ≈ $30, CELO ≈ $30.
  - `in_band` when max drift ≤ 500 bps.
  - `cooldown` when drift > 500 but last rebalance < 3600 s ago.
  - `drift` orders: all sells before all buys.
  - USDT deposit (USDT overweight, others under) → buys only.
  - orders below `minTradeUsd` dropped; none left → `orders_too_small`.
  - total order notional clipped to `remainingNotionalUsd`; 0 → `no_notional_left`.
  - `fundBuys` scales buys to available USDT and never exceeds it.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement: target USD per asset; sells = overweight non-USDT down to target (raw asset units); buys = underweight non-USDT (raw USDT units); clip proportionally to remaining notional.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat: rebalance planning`.

#### 4.4 Withdraw to USDT
- [ ] **Step 1: Failing tests:** $30 from a portfolio with CELO overweight sells CELO first; when USDT alone covers the amount, no sells; amount > total → sell everything (except fee reserve) and transfer all USDT; amounts never exceed holdings.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit — `feat: withdraw-to-USDT planning`.

---

## Task 5: Chain reads

**Files:** `lib/chain/client.ts`, `lib/chain/path.ts`, `lib/chain/reads.ts`; tests `tests/chain/path.test.ts`, `tests/chain/reads.int.test.ts` (only when `CELO_RPC_URL` set)

**Interfaces (produced):**
```ts
export const publicClient: PublicClient
export function encodePath(tokens: `0x${string}`[], fees: number[]): `0x${string}`
export function readHoldings(wallet: `0x${string}`): Promise<Holdings>                        // one multicall
export function readTwapPrices(): Promise<Prices>                                             // 1800 s, USDT = 1
export function readGuardLimits(wallet: `0x${string}`): Promise<{ remainingNotionalUsd: number; swapsLeft: number; limitsSet: boolean }>
export function isSessionValid(wallet: `0x${string}`, sessionAddress: `0x${string}`): Promise<boolean>   // KeyStore isValidKey
export function quoteExactInput(path: `0x${string}`, amountIn: bigint): Promise<bigint>         // QuoterV2 via simulateContract
export function sizeByImpact(path: `0x${string}`, amountIn: bigint, twapOut: (a: bigint) => bigint): Promise<{ amountIn: bigint; quote: bigint }>  // halve ≤ 3× while impact > 50 bps
export class OracleUnavailableError extends Error {}
```

#### 5.1 Path encoding
- [ ] **Step 1: Failing test:** `encodePath([USDT, USDC, CELO], [100, 100])` equals the hand-built packed bytes; mismatched lengths throw.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement with `encodePacked`. **Step 4:** Run. Expected: PASS. Commit — `feat: Uniswap V3 path encoding`.

#### 5.2 Reads (integration)
- [ ] **Step 1: Failing integration tests:** `readTwapPrices` XAUT0 within 2% of the quote for 1 XAUt0; `readHoldings` of the XAUt0/USDT pool non-zero; `quoteExactInput` 1 USDT→XAUt0 > 0; `readGuardLimits` of a fresh address → `limitsSet: false`; `sizeByImpact` with a huge amount returns a halved amount.
- [ ] **Step 2:** Run with `CELO_RPC_URL`. Expected: FAIL.
- [ ] **Step 3:** Implement; map `observe` revert to `OracleUnavailableError`.
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat: on-chain reads`.

---

## Task 6: Persistence, secrets, auth cookie

**Files:** `lib/crypto/sealed.ts`, `lib/db/schema.ts`, `lib/db/repo.ts`, `lib/auth.ts`, `drizzle.config.ts`; tests `tests/crypto/sealed.test.ts`, `tests/db/repo.int.test.ts`, `tests/auth.test.ts`

**Interfaces (produced):**
```ts
export function seal(plaintext: string, keyB64: string): string      // "v1:" + base64(iv|ct|tag), AES-256-GCM, 12-byte IV
export function unseal(sealed: string, keyB64: string): string
// schema: tables exactly as spec §6.4
export function createPendingSession(wallet: `0x${string}`, address: `0x${string}`, secretEnc: string): Promise<string>
export function activateSession(wallet: `0x${string}`, address: `0x${string}`, expiresAt: Date, caps: unknown): Promise<void>
export function setSessionStatus(sessionId: string, status: 'invalid' | 'revoked'): Promise<void>   // also sets secret_enc = NULL
export function gcPendingSessions(olderThan: Date): Promise<number>
export function getRunnablePortfolios(now: Date): Promise<RunnablePortfolio[]>   // active, active+unexpired session, past cooldown & next_attempt_at, no pending trade
export function tryLockPortfolio(id: string, ttlSec: 600, now: Date): Promise<boolean>   // atomic UPDATE … RETURNING
export function unlockPortfolio(id: string): Promise<void>
export function insertPendingTrades(portfolioId: string, orders: Order[], reason: string): Promise<string[]>
export function settleTrades(ids: string[], r: { status: 'ok' | 'failed'; txHash?: string; amountsOut?: bigint[]; feeUsd?: number; error?: string }): Promise<void>
export function markRebalanced(portfolioId: string, at: Date): Promise<void>               // resets fail_count
export function scheduleRetry(portfolioId: string, at: Date): Promise<number>              // increments and returns fail_count
export function addNotification(userId: string, body: string): Promise<void>
// lib/auth.ts
export function issueAuthCookie(wallet: `0x${string}`): string   // HMAC-SHA256(AUTH_SECRET), 7 days, httpOnly, Secure, SameSite=Lax
export function readAuthWallet(req: Request): `0x${string}` | null
```
(`RunnablePortfolio` = portfolio row + its active session row + user id.)

#### 6.1 Sealed secrets
- [ ] **Step 1: Failing tests:** round-trip; two seals differ; tampered ciphertext throws; wrong key throws.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement with Node `crypto`. **Step 4:** Run. Expected: PASS. Commit — `feat: AES-GCM sealed secrets`.

#### 6.2 Schema and repo
- [ ] **Step 1:** Provision Neon via Vercel Marketplace; pull `DATABASE_URL`.
- [ ] **Step 2: Failing integration tests:** second concurrent `tryLockPortfolio` → false (Review Focus 3); a portfolio with a `pending` trade is not runnable (Review Focus 3); `setSessionStatus(..., 'revoked')` nulls `secret_enc`; `getRunnablePortfolios` excludes paused, revoked, expired, in-cooldown and `next_attempt_at` in the future.
- [ ] **Step 3:** Implement schema, migrate, repo. **Step 4:** Run. Expected: PASS. Commit — `feat: database schema and repository`.

#### 6.3 Auth cookie
- [ ] **Step 1: Failing tests:** round-trip returns wallet; tampered → null; expired → null.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit — `feat: auth cookie`.

---

## Task 7: Agent execution

**Files:** `lib/altana/server.ts`, `lib/agent/tick.ts`, `app/api/tick/route.ts`, `.github/workflows/tick.yml`; tests `tests/altana/server.test.ts`, `tests/agent/tick.test.ts`

**Interfaces:**
- Consumes: 4, 5, 6, guard ABI (3), Altana SDK calls from 2.1.
- Produces:
```ts
// lib/altana/server.ts
export type GuardCall = { path: `0x${string}`; amountIn: bigint; minOut: bigint; deadline: bigint }
export type ExecResult = { status: 'ok'; txHash: `0x${string}`; amountsOut: bigint[]; feeUsd: number }
  | { status: 'failed'; kind: 'session_invalid' | 'transient'; code: string }
export function classifyError(e: unknown, sessionStillValid: boolean): { kind: 'session_invalid' | 'transient'; code: string }
export function simulateCalls(wallet: `0x${string}`, calls: GuardCall[]): Promise<{ ok: true } | { ok: false; code: string }>
export function executeOrders(a: { sessionSecret: `0x${string}`; wallet: `0x${string}`; sessionAddress: `0x${string}`; calls: GuardCall[] }): Promise<ExecResult>
// lib/agent/tick.ts
export type TickDeps = { repo; reads; exec: typeof executeOrders; simulate: typeof simulateCalls; alert: (text: string) => Promise<void>; now: () => Date; env: { paused: boolean; minTradeUsd: number } }
export type TickReport = { portfolioId: string; outcome: 'traded' | 'skipped' | 'locked' | 'oracle_unavailable' | 'session_invalid' | 'retry_scheduled' | 'error'; detail?: string }[]
export function runTick(deps: TickDeps): Promise<TickReport>
```

#### 7.1 executeOrders and error classification
- [ ] **Step 1: Failing tests** for `classifyError`: `call_not_permitted` → `session_invalid`; any error with `sessionStillValid=false` → `session_invalid`; `PriceDeviation`, `OLD`, `DailyNotionalExceeded`, `DailySwapsExceeded`, `spend_limit_exceeded`, `Too little received`, relay/network errors → `transient` (Review Focus 1).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `classifyError`; `simulateCalls` with `simulateContract({ account: wallet })` per call (decode custom errors); `executeOrders` = one Altana `execute` with all `rebalanceSwap` calls (deadline = now + 600 s) and `appCode`; catch thrown `AltanaError` and FAILED; on failure call `isSessionValid` and classify; on success parse `RebalanceSwap` events for `amountsOut` and the fee.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Live check with the 2.1 test wallet: one sell + one buy in a single `executeOrders`. Expected: one tx, both events, tag verified. Commit — `feat: batched guard execution with error classification`.

#### 7.2 runTick
- [ ] **Step 1: Failing tests** (fakes):
  - `AGENT_PAUSED` → returns `[]`, no reads.
  - drift > 500 bps → simulate, `insertPendingTrades`, one `exec` with sells before buys, buys funded via `fundBuys` from USDT surplus + Σ sell `minOut`, `minOut = quote * 9900n / 10000n`, `settleTrades ok`, `markRebalanced`, one notification.
  - locked portfolio → `locked`, no exec (Review Focus 3).
  - `OracleUnavailableError` → `oracle_unavailable`, `scheduleRetry`, no exec (Review Focus 1).
  - simulate fails with `PriceDeviation` → `retry_scheduled`, session untouched, no exec, no fee spent (Review Focus 1).
  - exec `transient` → trades `failed`, `scheduleRetry`, session untouched; fail_count > 3 → `alert` called.
  - exec `session_invalid` → `setSessionStatus('invalid')`, one notification.
  - guard limits not set or 0 remaining → skip, no exec.
  - an exception inside one portfolio → `error` outcome, `alert`, unlock still called, other portfolios still processed.
- [ ] **Step 2:** Run `npx vitest run tests/agent`. Expected: FAIL.
- [ ] **Step 3:** Implement `runTick` per spec §6.3 (bounded concurrency across wallets, e.g. 4; sequential within a wallet).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** `app/api/tick/route.ts`: `export const maxDuration = 300`; `POST`; constant-time compare `Authorization: Bearer ${TICK_SECRET}` (401 otherwise); also run `gcPendingSessions`; return the report.
- [ ] **Step 6:** Commit — `feat: agent tick`.

#### 7.3 Schedulers
- [ ] **Step 1:** `.github/workflows/tick.yml`: `cron: '*/15 * * * *'` + `workflow_dispatch`; `curl -fsS -X POST -H "Authorization: Bearer $TICK_SECRET" $APP_URL/api/tick`.
- [ ] **Step 2:** Add a cron-job.org job calling the same endpoint every 15 min (lock makes double calls safe).
- [ ] **Step 3:** Deploy; trigger `workflow_dispatch`. Expected: 200 + JSON report. Commit — `chore: tick schedulers`.

---

## Task 8: APIs and client call builders

**Files:** `app/api/session-key/route.ts`, `app/api/session-key/activate/route.ts`, `app/api/portfolio/route.ts`, `app/api/holdings/route.ts`, `lib/altana/client.ts`; tests `tests/api/*.test.ts`, `tests/altana/client.test.ts`

**Interfaces (produced):**
```ts
// POST /api/session-key {wallet} → {sessionAddress}         no auth; rate limit 5/hour per IP and per wallet; status 'pending'
// POST /api/session-key/activate {wallet, sessionAddress, preset} → sets auth cookie, {portfolioId}
//      requires isSessionValid(wallet, sessionAddress); creates the user + portfolio (one active portfolio per wallet)
// GET  /api/holdings?wallet= → {holdings (string raw), prices, totalUsd}            public, read-only
// GET  /api/portfolio → {portfolio, holdings, weights, targets, trades[], session, limits, needsLimitUpdate}   auth
// PATCH /api/portfolio {preset?} | {status: 'paused'|'active'|'revoked'} → {ok}    auth; 'revoked' also deletes the secret
// lib/altana/client.ts
export function capsFor(holdings: Holdings, prices: Prices, celoFeeCapRaw: bigint): { token: `0x${string}`; limit: bigint; period: 'day' }[]
export function buildOnboardingCalls(a: { guard: `0x${string}`; tokens: `0x${string}`[]; maxNotionalPerDayUsdt: bigint }): Call[]   // approve(guard, maxUint256) per token + setLimits(maxNotional, 24)
export function buildSessionGrant(a: { sessionAddress: `0x${string}`; guard: `0x${string}`; caps: ReturnType<typeof capsFor>; expiry: number }): SessionGrant
export function buildStopCalls(a: { guard: `0x${string}`; tokens: `0x${string}`[] }): Call[]                                       // approve(guard, 0) per token
export function buildWithdrawCalls(a: { guard: `0x${string}`; sells: GuardCall[]; usdt: `0x${string}`; to: `0x${string}`; amountRaw: bigint }): Call[]
export function buildLimitUpdateCalls(a: { guard: `0x${string}`; maxNotionalPerDayUsdt: bigint }): Call[]
```
(`Call`, `SessionGrant` = Altana SDK types recorded in 2.1. Owner `execute`s also pass `appCode`.)

#### 8.1 Session key create + activate
- [ ] **Step 1: Failing tests:** create response never contains a 64-hex secret; stored secret unseals to a key whose address equals `sessionAddress`; 6th create in an hour → 429; activate with `isSessionValid=false` → 409; activate success sets the auth cookie and creates one portfolio with the preset's targets; second activate for the same wallet with an active portfolio → 409.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement (server key path, or the spec §6.1 fallback if 2.1 Step 6 says so).
- [ ] **Step 4:** Run. Expected: PASS. Commit — `feat: session key creation and activation`.

#### 8.2 Portfolio and holdings APIs
- [ ] **Step 1: Failing tests:** unauthenticated GET/PATCH → 401; PATCH unknown preset → 400; PATCH `revoked` nulls the secret (via repo); `needsLimitUpdate` true when total value > 1.5 × value at grant; `/api/holdings` rejects a non-address `wallet` with 400.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit — `feat: portfolio and holdings APIs`.

#### 8.3 Client call builders
- [ ] **Step 1: Failing tests:** `buildSessionGrant` has exactly one call permission: guard + `rebalanceSwap` selector, nothing else; `buildOnboardingCalls` = one `approve(guard, maxUint256)` per token + one `setLimits(x, 24)`; `capsFor` for $100 balanced → USDT cap 55 USDT raw and a CELO cap ≥ fee cap; `buildStopCalls` approves 0; `buildWithdrawCalls` ends with `USDT.transfer(to, amount)`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit — `feat: Altana call builders`.

---

## Task 9: Notifications and team alerts

**Files:** `lib/notify/messages.ts`, `lib/notify/alert.ts`; test `tests/notify/messages.test.ts`

**Interfaces (produced):**
```ts
export function tradeMessage(t: { orders: { asset: AssetId; side: 'buy'|'sell'; usd: number }[]; reason: 'initial'|'drift'; driftBps?: number; txHash: string; feeUsd: number }): string
export function sessionInvalidMessage(): string
export function teamAlert(text: string): Promise<void>     // fetch Telegram sendMessage to TEAM_TELEGRAM_CHAT_ID; no-op if env missing
```

- [ ] **Step 1: Failing tests:** a drift message lists each order's asset and USD (2 decimals), the drift in %, the fee, and a `https://celoscan.io/tx/` link; messages never contain return promises such as "guaranteed profit" or "guaranteed returns".
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement English templates and `teamAlert`; wire into tick deps. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Manual: force a failing tick in preview; team chat receives the alert. Commit — `feat: notifications and team alerts`.

---

## Task 10: User interface (English)

Responsive: build every screen mobile-first and check it at 390 px and 1440 px (desktop: sidebar nav, onboarding stepper rail, two-column dashboard; see spec §5 Platforms/UX principles). Each subtask ends with a manual check on the deployed preview with a fresh passkey wallet and small real funds, then a commit.

**Files:** `app/page.tsx`, `app/deposit/page.tsx`, `app/plan/page.tsx`, `app/approve/page.tsx`, `app/dashboard/page.tsx`, `app/_components/*`

#### 10.1 Create wallet
- [ ] **Step 1:** Landing: product in 3 lines (no return promises) + "Create wallet with Face ID" → `createPasskeyWallet` → store wallet address client-side → `/deposit`.
- [ ] **Step 2:** Manual: wallet address shown. Commit — `feat(ui): passkey wallet creation`.

#### 10.2 Deposit
- [ ] **Step 1:** Address + QR + copy; "Send only USDT, and pick the Celo network when withdrawing from your exchange"; "Add 1–2 CELO for fees" (+ faucet link per 2.4); exchange guide per 2.4; poll `GET /api/holdings` until investable USDT ≥ 30 and CELO > fee reserve, then → `/plan`; warn if other tokens are detected.
- [ ] **Step 2:** Manual with a real deposit. Commit — `feat(ui): deposit screen`.

#### 10.3 Preset picker
- [ ] **Step 1:** Three preset cards with % per asset; note "Gold here is XAUt0: it tracks the world gold price, not physical or local gold such as SJC"; "Rebalances when any asset drifts more than 5 pts". Every onboarding step has a Back button to the previous step.
- [ ] **Step 2:** Manual. Commit — `feat(ui): preset picker`.

#### 10.4 Permission review, grant, activate
- [ ] **Step 1:** Plain-language list (can: swap between the portfolio's assets, max per day, funds always return to your wallet; cannot: send to others, withdraw; expires in 30 days). Flow: `POST /api/session-key` → owner `execute(buildOnboardingCalls)` → `grantSession(buildSessionGrant)` (combined as 2.1 allows) → `POST /api/session-key/activate` → `/dashboard`. Show how many Face ID prompts to expect.
- [ ] **Step 2:** Manual: KeyStore shows the grant; the next tick performs the initial allocation with tagged txs. Commit — `feat(ui): permission review and grant`.

#### 10.5 Dashboard
- [ ] **Step 1:** Total USD (investable), per-asset bars current vs target, max drift vs 5%, last rebalance, activity feed (trades + notifications, celoscan links), session expiry, "Update limits" banner when `needsLimitUpdate`.
- [ ] **Step 2:** Manual against on-chain balances. Commit — `feat(ui): dashboard`.

#### 10.6 Owner actions
- [ ] **Step 1:** "Deposit more" (address); "Change portfolio" (PATCH preset); "Withdraw to USDT" (amount + checksummed address + confirm → `planWithdrawToUsdt` → `buildWithdrawCalls`); "Stop agent" (Altana revoke + `buildStopCalls` → PATCH `revoked`); "Update limits" (`buildLimitUpdateCalls` + new session grant; note increases apply after 24 h).
- [ ] **Step 2:** Manual each action on mainnet with small amounts; after "Stop agent" the next tick does not process the portfolio. Commit — `feat(ui): owner actions`.

---

## Task 11: Hackathon deliverables

**Files:** `app/agent-registration.json/route.ts`, `scripts/register-agent.ts`, `README.md`

#### 11.1 ERC-8004 registration
- [ ] **Step 1:** Route serves `{"type":"https://eips.ethereum.org/EIPS/eip-8004#registration-v1","name","description","image","services":[{"name":"web","endpoint":APP_URL}],"x402Support":false,"active":true,"supportedTrust":["reputation"],"registrations":[]}`.
- [ ] **Step 2:** `scripts/register-agent.ts`: from the declared entry wallet (EOA via `AGENT_OWNER_KEY`, or the Altana wallet if organizers require it per 2.4), tagged with `ATTRIBUTION_CODE`, call `register(APP_URL + "/agent-registration.json")` on `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`; read `agentId` from `Registered`; update `registrations`; `setAgentURI`.
- [ ] **Step 3:** Run. Expected: agent visible on 8004scan.io. Commit — `feat: ERC-8004 agent registration`.

#### 11.2 README and submission
- [ ] **Step 1:** README: what it does; architecture (spec §6); relayer architecture; guard address + verified source; security model table with the worst-case bleed (spec §6.6); guardian role; how to verify tags (`verifyTx`); tagged transactions; independent wallets; agent id.
- [ ] **Step 2:** Fill the entry with the Loops CLI (`npx loopshouse project update -e agents-open-for-business ...`; check `project fields` until `missing` is empty). Required: name, logo, tagline, description, repoUrl, walkthrough video, ≥ 1 screenshot, demo URL; answers: Agent wallet, Team contacts, Payout wallet on Celo, ERC-8004 agent ID, Attribution tag `celo_400e6a5862d6`, Named user (who, the job, where users/volume came from), founder/project X handles, follow @Celo and @CeloDevs. Also fill "Altana Agent Wallets track details": Altana wallet address, session limits (spend cap, contract allowlist, expiry) and a revoke tx hash. Optional: file an Altana product review as a GitHub issue (5,000 XP) and link it.
- [ ] **Step 3:** Confirm `project get` shows `hasIdentity: true` and a `firstTaggedTx` before Mon 7 Dec 2026, 09:00 GMT. Commit — `docs: README for submission`.

---

## Task 12: Pilot with real users (user-led)

- [ ] **Step 1:** Recruit the first community and the named user; share the link and a short English guide (USDT + 1–2 CELO on the Celo network).
- [ ] **Step 2:** For each wallet, confirm its funding source is not a team address (celoscan inbound transfers); list in README.
- [ ] **Step 3:** Watch team alerts; spot-check tags with `verifyTx`; fix issues as new tasks.

---

## Task 13: Post-MVP (only after Task 12 has real users)

- [ ] 13.1 User Telegram notifications (single-use, 15-min `/start` link tokens).
- [ ] 13.2 Session renewal flow and expiry reminders.
- [ ] 13.3 Weekly summary.
- [ ] 13.4 Custom allocations (each asset ≥ 10%, CELO ≤ 30%).
- [ ] 13.5 USDC/USAT deposit conversion.
