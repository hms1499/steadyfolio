# BTC and ETH in Every Preset (Guard v2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every preset invests in USDT / gold (XAUt0) / BTC (WBTC) / ETH (WETH) through a second immutable guard, CELO above 10 is sold into the mix, and v1 wallets can move over from the dashboard.

**Architecture:**
- **Guard v2** is the unchanged `RebalanceGuard.sol` deployed with new constructor arguments.
- **App:** one asset list for the invested mix (`ASSETS`) and one for every token the guard may move (`GUARD_TOKENS`, which adds sell-only CELO). The planner already handles any held asset without a target as "sell the excess"; v2 raises the kept CELO from 1 to 10.
- **Legacy (v1) wallets** are detected from the guard stored in their session setup, and moved by reusing the Stop flow and then the normal onboarding.

**Tech Stack:** Next.js 16, TypeScript, viem, Vitest, Foundry (Solidity 0.8.26), Altana SDK, Neon/Drizzle.

**Spec:** `docs/superpowers/specs/2026-12-02-btc-eth-assets-design.md`. The parent spec is `docs/superpowers/specs/2026-11-27-celo-rebalance-agent-design.md`.

## Global Constraints

- **Chain:** Celo mainnet only (42220).
- **Tags:** every app-caused tx is tagged `celo_400e6a5862d6`. Exceptions: the guard deploy (Foundry) and the SDK's grant/revoke.
- **Session scope:** a session may only call `RebalanceGuard.rebalanceSwap`. Never grant `approve`, `transfer` or `setLimits`.
- **No admin path:** the guard stays immutable. Do not add any admin path to change its allowlist.
- **Never without the user's explicit OK for that exact action:** mainnet deploy, mainnet tx, production deploy, Loops update.
- **Funding:** the team never funds user wallets.
- **Presets** (bps, USDT/XAUT0/WBTC/WETH):
  - defensive 6000/2000/1000/1000
  - balanced 4000/2500/2000/1500
  - growth 2500/2500/3000/2000
- **Amounts:** kept CELO = 10 CELO (`10n * 10n ** 18n`); `RULES.minPortfolioUsd` stays 30; CELO deposit gate stays 19 CELO.
- **Guard v2 constructor:**
  - router `0x5615CDAb10dc425a742d643d949a7F474C01abc4`
  - factory `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc`
  - usdt `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`
  - intermediate USDC `0xcebA9300f2b948710d2653dD7B07f33A8B32118C`
  - portfolio tokens: USDT, XAUt0, WBTC, WETH, CELO
  - twapWindow 1800, extraBandBps 75, minNotional 1e6
  - guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150`
- **Hops:**
  - XAUt0/USDT 3000 `0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9`
  - WBTC/USDT 3000 `0x57332c214E647063bB4c5A73e5A8b7bbA79Be1E4`
  - WETH/USDT 100 `0xF55791AfBB35aD42984f18D6Fe3e1fF73D81900c`
  - CELO/USDT 100 `0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac`
- **Tokens:**
  - WBTC `0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d`, 8 decimals
  - WETH `0xD221812de1BD094f35587EE8E174B07B6167D9Af`, 18 decimals
- **Guard v1:** `GUARD_V1 = 0x78316fE341703DFCE5028Bb58fE02903AeB80116`; its tokens are USDT, XAUt0, CELO.
- **Copy:**
  - "BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT."
  - The XAUt0 world-gold note stays.
  - Never promise returns.
- **Workflow:** TDD; commit per task on `main`; code, comments and commits in English.

## Review Focus

1. **A v1 wallet after `GUARD_ADDRESS` switches to v2:** the tick must skip it quietly (`guard_limits`), and the dashboard must offer Move/Stop, never a broken Withdraw. (Task 5 test.)
2. **Excess CELO worth less than `minTradeUsd`:** no CELO order and no loop of `orders_too_small` claims "off target" for a tiny CELO dust. (Task 2 test.)
3. **A WBTC order at 8 decimals:** `usdToRaw` must never round up past holdings, and a $2 WBTC buy must produce a non-zero `amountIn`. (Task 2 test.)
4. **A pending v1-era attempt reconciled after the switch:** `recoverAttempt` must accept XAUT0/CELO legs and also WBTC/WETH. (Task 2 test.)
5. **A mover with gold but under 30 USDT:** the deposit gate must count total value, not USDT alone, or Move sends them to a deposit screen they cannot pass. (Task 5 test.)

---

### Task 1: Asset set, tokens, presets and price reads

**Files:**
- Modify: `lib/config.ts`, `lib/chain/reads.ts`, `lib/rebalance/weights.ts`, plus the `Record<AssetId, …>` maps that must compile with the new ids: `app/_components/data.ts` (`ASSET_LABEL`, `ASSET_COLOR`) and `app/_landing/portfolio-preview.tsx` (its label/color maps). Use WBTC "Bitcoin" and WETH "Ether"; pick two colors inside the cream palette, distinct from gold `#d9a441` and spot `#005fb0`.
- Modify (tests): `tests/rebalance/config.test.ts`, `tests/rebalance/weights.test.ts`, `tests/rebalance/plan.test.ts` (drop the 2-asset cases and switch `presetsFor(3)` to `PRESETS`), `tests/chain/ticks.test.ts`

**Interfaces:**
- Produces:
  - `AssetId = "USDT" | "XAUT0" | "WBTC" | "WETH" | "CELO"`.
  - `ASSETS: AssetId[]` = `["USDT","XAUT0","WBTC","WETH"]` (invested).
  - `GUARD_TOKENS: AssetId[]` = `[...ASSETS, "CELO"]`.
  - `TOKENS` gains `WBTC` and `WETH`.
  - `ROUTES` gains WBTC (fee 3000) and WETH (fee 100) direct buy/sell; CELO keeps fee 100.
  - `PRESETS` uses the new weights.
  - `CELO_KEEP = 10n * 10n ** 18n`; `RULES.minPortfolioUsd` unchanged (30).
  - `GUARD_V1: Addr`; `V1_TOKENS: Addr[]` = USDT, XAUt0, CELO addresses.
  - `CELO_FEE_RESERVE` stays 1 CELO, used only as the session fee cap.
  - Removed: `ASSET_MODE`, `assetsFor`, `presetsFor`, `PRESETS_2`.
  - `investable(h: Holdings): Holdings` keeps the four invested assets and CELO above `CELO_KEEP` under key `CELO` (0n when at or below).
  - `readHoldings(wallet)` returns every `GUARD_TOKENS` balance.
  - `readTwapPrices()` returns prices for XAUT0, WBTC, WETH, CELO (USDT = 1); `POOLS` gains WBTC and WETH.

- [ ] **Step 1: Update the config, weights and tick tests**
  - `config.test.ts`:
    - every preset sums to 10000 and has no CELO key;
    - every `ASSETS` entry is ≥ 1000;
    - `PRESETS.defensive` equals `{ USDT: 6000, XAUT0: 2000, WBTC: 1000, WETH: 1000 }`; balanced `{ USDT: 4000, XAUT0: 2500, WBTC: 2000, WETH: 1500 }`; growth `{ USDT: 2500, XAUT0: 2500, WBTC: 3000, WETH: 2000 }`;
    - `TOKENS.WBTC.decimals === 8`, `TOKENS.WETH.decimals === 18`;
    - `GUARD_TOKENS` equals `[...ASSETS, "CELO"]`;
    - `CELO_KEEP === 10n * 10n ** 18n`; `RULES.minPortfolioUsd === 30`.
  - `weights.test.ts`:
    - `investable({ CELO: 141n * 10n ** 18n }).CELO === 131n * 10n ** 18n`;
    - `investable({ CELO: 9n * 10n ** 18n }).CELO === 0n`.
  - `ticks.test.ts`: `tickToUsdtPrice(t, false, 8, 6)` for a WBTC-like pair (token0 8 decimals) gives the price the tick implies (compute the tick for 100000 USDT per BTC, `toBeCloseTo(100000, -2)`).
  - Delete the "2-asset mode" tests and the old "subtracts exactly 1 CELO" case.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/rebalance tests/chain/ticks.test.ts` → FAIL on the missing exports and values.
- [ ] **Step 3: Implement the interfaces above** in `lib/config.ts`, `lib/rebalance/weights.ts` and `lib/chain/reads.ts`. `readHoldings` and `readTwapPrices` iterate `GUARD_TOKENS`.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` and `npm test` → no type errors, all tests pass. Fix any other import of a removed export minimally (e.g. replace `presetsFor(3)` with `PRESETS`).
- [ ] **Step 5: Commit** `feat(config): WBTC/WETH assets, v2 presets, keep 10 CELO`.

### Task 2: Planner, sizing and tick with five tokens

**Files:**
- Modify: `lib/rebalance/plan.ts`, `lib/agent/tick.ts`
- Test: `tests/rebalance/plan.test.ts`, `tests/agent/tick.test.ts`

**Interfaces:**
- Consumes: Task 1 (`investable`, `ROUTES`, `PRESETS`, `TOKENS`).
- Produces:
  - `Order.asset: Exclude<AssetId, "USDT">`, unchanged type that now includes WBTC/WETH.
  - `planRebalance` iterates the union of `targets` keys and held non-USDT keys, so CELO (no target) is only ever sold.

- [ ] **Step 1: Write the failing tests** in `plan.test.ts`. Prices are `{ USDT: 1, XAUT0: 4000, WBTC: 100000, WETH: 3000, CELO: 0.06 }`.
  - `"sells CELO above the kept 10 into the mix"`: `investable({ USDT: 20e6, CELO: 141 CELO })` with balanced targets → the first order is `{ asset: "CELO", side: "sell", amountIn: 131 CELO }`, and no CELO buy exists.
  - `"ignores CELO dust under minTradeUsd"`: `investable({ USDT: 60e6, CELO: 12 CELO })`, initial plan → no CELO order.
  - `"buys WBTC at 8 decimals without rounding up"`: initial plan from `{ USDT: 100e6 }` with growth targets → the WBTC buy has `amountIn === 30_000000n` (USDT raw), and a WBTC sell from `{ WBTC: 12345n }` never exceeds `12345n`.
  - `"initial growth plan buys XAUT0, WBTC and WETH"`: order assets are `["XAUT0","WBTC","WETH"]`, all buys.

  In `tick.test.ts`, add `"reconciles pending WBTC and WETH legs"`: same shape as the existing XAUT0 reconcile test, with legs `WBTC` and `WETH` → settled, no throw.
- [ ] **Step 2: Run** `npx vitest run tests/rebalance/plan.test.ts tests/agent/tick.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
  - `plan.ts`: replace `risky(targets)` in `planRebalance` with the union of target keys and holdings keys (minus USDT); a key with no target counts as target 0.
  - `tick.ts` `recoverAttempt`: accept any `leg.asset` that is a key of `ROUTES`, instead of the hard-coded XAUT0/CELO check.
- [ ] **Step 4: Run** `npm test` → all pass.
- [ ] **Step 5: Commit** `feat(rebalance): plan and reconcile WBTC/WETH, sell excess CELO`.

### Task 3: Session caps, approvals and on-chain setup checks over the guard tokens

**Files:**
- Modify: `lib/altana/client.ts` (`capsFor`), `lib/chain/setup.ts:62`, `lib/altana/onboard.ts:36`
- Test: `tests/altana/client.test.ts`, `tests/chain/setup.test.ts`, `tests/altana/onboard.test.ts`

**Interfaces:**
- Consumes: Task 1 (`ASSETS`, `GUARD_TOKENS`, `investable`, `CELO_FEE_RESERVE`).
- Produces: `capsFor(holdings: Holdings, prices: Prices, celoFeeCapRaw: bigint): SpendCap[]`, with the same signature and five caps:
  - each `ASSETS` token gets 55% of the investable value (`investable(holdings)`, excess CELO included) priced in that token;
  - CELO gets `investable(holdings).CELO + celoFeeCapRaw`.

  Onboarding approvals and setup checks use `GUARD_TOKENS`.

- [ ] **Step 1: Write the failing tests.**
  - `client.test.ts` `"$100 balanced v2 → caps for USDT, XAUT0, WBTC, WETH worth $55 each, CELO = excess + fee cap"`. Holdings are `{ USDT: 100e6, CELO: 12 CELO }` with the Task 2 prices; the expected CELO limit is `2 CELO + 1 CELO`, and token order follows `GUARD_TOKENS`.
  - `setup.test.ts` and `onboard.test.ts`: existing approval expectations now list five tokens in `GUARD_TOKENS` order.
- [ ] **Step 2: Run** `npx vitest run tests/altana tests/chain/setup.test.ts` → FAIL.
- [ ] **Step 3: Implement.** In `capsFor`, map `ASSETS`, then push the CELO cap; `setup.ts` and `onboard.ts` map `GUARD_TOKENS` instead of `ASSETS`.
- [ ] **Step 4: Run** `npm test` → pass.
- [ ] **Step 5: Commit** `feat(altana): session caps and approvals for the v2 guard tokens`.

### Task 4: Guard v2 deploy script and fork tests

**Files:**
- Create: `contracts/script/GuardV2Config.sol`, a library with `portfolio() returns (address[] memory)`, `hops() returns (RebalanceGuard.Hop[] memory)` and the constants from Global Constraints.
- Modify: `contracts/script/Deploy.s.sol` (deploy with `GuardV2Config`; the v1 values move to a comment with the v1 address).
- Create: `contracts/test/RebalanceGuardV2.t.sol`, which forks at the latest block (`vm.createSelectFork(rpc)`; the pools are recent) and builds the guard from `GuardV2Config`.

**Interfaces:**
- Produces: `GuardV2Config.portfolio()` and `GuardV2Config.hops()`; the script logs the deployed address.

- [ ] **Step 1: Write the failing fork tests.** Reuse the `_ready`/`_swap`/`_assertGuardClean` pattern from `RebalanceGuard.t.sol`, extended to WBTC/WETH approvals.
  - `test_UsdtToWbtc_OutputToCaller` and `test_WbtcToUsdt`: 50 USDT in, WBTC received by the wallet, the guard is clean.
  - `test_UsdtToWeth_OutputToCaller` and `test_WethToUsdt`: the same for WETH.
  - `test_RevertsWhen_WethUsdt3000NotAllowed`: path WETH/USDT fee 3000 → `HopNotAllowed`.
  - `test_Constructor_AcceptsV2Config`: each hop's pool matches `getPool`.

  CELO paths stay live-only (forge cannot move CELO on a fork).
- [ ] **Step 2: Run** `cd contracts && forge test --match-contract RebalanceGuardV2Test` → FAIL (no config library).
- [ ] **Step 3: Implement** `GuardV2Config.sol` and the `Deploy.s.sol` change.
- [ ] **Step 4: Run** `forge build && forge test` → all pass (CELO fork skips unchanged). Then do a dry run: `GUARDIAN_ADDRESS=0xA5caD7c4C919c68EbAaEcC1bA124363C10696150 forge script script/Deploy.s.sol --fork-url $CELO_RPC_URL` → it logs an address, with no broadcast.
- [ ] **Step 5: Commit** `feat(guard): v2 config with WBTC and WETH hops`.

### Task 5: Legacy v1 wallets: detection, Move flow and the value-based deposit gate

**Files:**
- Modify: `app/api/portfolio/route.ts`, `app/dashboard/summary.ts`, `app/dashboard/actions.tsx`, `app/dashboard/page.tsx`, `app/_components/data.ts` (`depositOk`), `app/deposit/page.tsx`
- Test: `tests/api/portfolio.test.ts`, `tests/app/dashboard-summary.test.ts`, a new `tests/app/deposit-gate.test.ts`

**Interfaces:**
- Consumes: Task 1 (`GUARD_V1`, `V1_TOKENS`, `GUARD_TOKENS`, `RULES.minPortfolioUsd`).
- Produces:
  - `GET /api/portfolio` adds `legacy: boolean`, which is true when the active session's `setup?.guard` (lower-cased) differs from `GUARD_ADDRESS`, or when `setup` is null.
  - `guard` is `GUARD_V1` when legacy, otherwise `GUARD_ADDRESS`.
  - `Portfolio` (summary.ts) gains `legacy: boolean`.
  - `statusLine` returns `{ tone: "wait", text: "A new mix with BTC and ETH is available. Move to it to keep the agent trading." }` for a running legacy portfolio, checked right after the pending-trade case.
  - `depositOk(h)` returns `{ value: h.totalUsd >= RULES.minPortfolioUsd, celo: CELO raw >= ONBOARDING_CELO }`; it replaces the `usdt` key, and callers update.

- [ ] **Step 1: Write the failing tests.**
  - `portfolio.test.ts` `"GET marks a session set up on another guard as legacy and returns that guard"`: the session `setup.guard` is v1 and `GUARD_ADDRESS` is stubbed to a v2 address → `legacy: true`, `guard === GUARD_V1`. Plus the converse case, where they match → `legacy: false`.
  - `dashboard-summary.test.ts`: the legacy status text above takes priority over "On target".
  - `deposit-gate.test.ts`:
    - `depositOk({ totalUsd: 31, holdings: { USDT: "14000000", CELO: 141 CELO } })` → `{ value: true, celo: true }`;
    - `totalUsd: 29` → `value: false`.
- [ ] **Step 2: Run** the three files → FAIL.
- [ ] **Step 3: Implement.**
  - **API and summary:** as in Interfaces.
  - **Dashboard Move flow:** for a legacy portfolio, the dashboard shows a "Move to the new mix" button where Withdraw would be, and hides Withdraw.
  - **Move click:** first checks CELO ≥ `RENEW_CELO`, otherwise shows the same "Deposit about … CELO first." text as `accessNotice`. Then it runs the existing `stop()` with `tokens: V1_TOKENS` and `guard: p.guard` (GUARD_V1), then `router.push("/plan")`.
  - **`stop()`:** uses `p.legacy ? V1_TOKENS : GUARD_TOKENS addresses` for `buildStopCalls`.
  - **Deposit page:** shows "Value ≥ $30" from `data.totalUsd` and "CELO ≥ 19".
- [ ] **Step 4: Run** `npm test && npm run lint` → pass.
- [ ] **Step 5: Commit** `feat(dashboard): move v1 wallets to the BTC/ETH mix`.

### Task 6: Labels, colors, copy and disclosures

**Files:**
- Modify:
  - `app/plan/page.tsx` (`INFO.growth.desc`: "More BTC and ETH, larger swings accepted."; disclosure paragraph)
  - `app/approve/page.tsx` (Can row: "Swap between USDT, gold, BTC and ETH inside your own wallet, only through the guard contract.")
  - `app/dashboard/page.tsx` (Access "+" row, same wording)
  - `app/start/page.tsx` (hero line names USDT · gold · BTC · ETH)
  - `app/agent-registration.json/route.ts` (description names the four assets plus the WBTC/WETH note)
  - `README.md` (How it works, presets, guard v2 address placeholder `TBD at deploy`, disclosure)
- Test: `tests/app/agent-registration.test.ts` (the description contains "WBTC and WETH" and "No returns are promised").

- [ ] **Step 1: Update** `agent-registration.test.ts` with those two `toContain` assertions; run → FAIL.
- [ ] **Step 2: Implement** the copy and maps above. The disclosure sentence is verbatim from Global Constraints.
- [ ] **Step 3: Run** `npm test && npm run lint && npm run build` → pass. Then run `npm run dev` and check `/`, `/plan`, `/approve`, `/dashboard` (mocked) at 390 and 1440 px: four colored segments, each with a text label, and no horizontal scroll.
- [ ] **Step 4: Commit** `feat(ui): Bitcoin and Ether in presets, WBTC/WETH disclosure`.

### Task 7: Mainnet rollout (human checkpoints; every step needs the user's explicit OK)

**Files:**
- Modify: `docs/HANDOFF.md`, `docs/verification-results.md`, `README.md` (guard v2 address)

- [ ] **Step 1: Re-read the facts.** Pool reserves and cardinality for the four hops (the scratch script approach in the spec); identify the bridge contract for WBTC/WETH; record both in `verification-results.md`.
- [ ] **Step 2: Deploy (user OK).** `forge script script/Deploy.s.sol --rpc-url $CELO_RPC_URL --broadcast --verify`, with a user-funded deployer. Record the address and tx.
- [ ] **Step 3: Live checks (user OK, user funds a team Altana wallet).** Use the 7.1 pattern from `scripts/verify/guard-batch.ts`:
  - buy and sell WBTC, buy and sell WETH;
  - one 4-leg batch;
  - one CELO excess sell.

  Then run `verifyTx` → every tx carries `celo_400e6a5862d6`. Record them in `verification-results.md`.
- [ ] **Step 4: Switch the environment (user OK).** Set `GUARD_ADDRESS` to v2 on Production and Preview; Preview keeps `AGENT_PAUSED=true`. Deploy production from a clean `git archive` export. Then check: pages 200, tick 401 without a token, and a v1 portfolio's tick outcome is `skipped/guard_limits`.
- [ ] **Step 5: Move the builder's wallet (user OK, ~8.5 CELO grant).** Run the dashboard Move flow on `0x45a0…686`, then wait for the first v2 rebalance; `verifyTx` → tagged.
- [ ] **Step 6: Update the docs and commit.** README guard v2 address, HANDOFF state, Loops description draft (no `--confirm` until the user approves). Commit `docs: guard v2 live`.
