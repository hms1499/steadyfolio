# Steadyfolio — Design

> Product name: **Steadyfolio** — a Celo rebalance agent ("Set your mix. Stay steady.").
> Date: 2026-11-27 (rev. 2 after senior review). Hackathon: Agents Open for Business (Loops House × Celo), track **Altana Smart Agentic Wallets**.
> Submission deadline: **Mon 7 Dec 2026, 09:00 GMT**. Winners announced 11 Dec.

## 1. Intent and why

Everyday crypto users worldwide want to hold a small portfolio of **USDT + gold (XAUt0) + CELO** at a preset allocation, but they don't have time to watch it and don't want to hand funds to an exchange or a custodial bot. An agent **rebalances the portfolio** automatically when weights drift, acting from the **user's own Altana wallet** under a tightly scoped **session key** (may only call our guard contract, daily cap, 30-day expiry, instant revoke).

This is a **real MVP** (real users, real funds on Celo mainnet), not a demo. Core value: keep the risk level the user chose, "sell high, buy low" automatically, funds never leave the wallet. **No return promises** (evidence that rebalancing beats buy-and-hold is weak; the credible benefits are risk control and discipline).

Track judging (25% each): quality of execution, clear value proposition, initial traction with tagged onchain activity, a named user with a real job done.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- A user without deep crypto knowledge onboards in minutes, on phone or desktop: create wallet with Face ID, deposit USDT (+ a little CELO for fees), pick a preset, approve permissions.
- The agent rebalances automatically, safely and transparently (every trade has a reason and a celoscan link).
- Real users onboarding by ~2 Dec; by 7 Dec: 10–20 independent wallets (not funded by the team) running, with ERC-8021-tagged transactions; at least one named user.

**Non-goals (MVP)**
- No Aave/yield, lending, leverage, ETH, x402, Textile.
- No custom allocations — presets only.
- No multiple stablecoins: deposits are USDT only (no USDC/USAT/USDm conversion).
- No mixed-asset withdrawals — withdraw to USDT only.
- No session renewal flow, no weekly summary, no user Telegram bot (in-app activity feed instead). These are post-MVP (plan Task 13).
- No fund-holding vault, no momentum/signal strategies.

**Anti-goals (failure even if it works)**
- A leaked session key or compromised server moves funds out of a user's wallet, or bleeds value faster than the documented bound (§6.6).
- A routine guard revert (price moved, oracle young, limit hit) permanently stops a user's portfolio.
- Fees erode the portfolio (too many / too small trades), or the agent sells the CELO needed to pay fees.
- Users mistake XAUt0 for domestic SJC gold, or read the product as promising returns.
- Transactions are untagged and don't count as traction.

## 3. Constraints

**Hackathon rules**
- Only Celo mainnet counts. Code written from 20 Nov onward. Public GitHub repo present at registration.
- The agent must be registered on **ERC-8004** (Identity Registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) from the wallet declared in the entry (ask organizers whether that must be an Altana wallet).
- Every transaction that should count must carry the **ERC-8021 tag**; the tag is issued at enrollment and **cannot be added retroactively** → enroll before any real transaction. Tag owner transactions too (onboarding, stop, withdraw).
- The agent must act from an Altana wallet under a session key. Sponsored gas doesn't count as a builder contribution; the README must describe the relayer architecture.
- "Independent user": a wallet outside the team, not funded by the team or its main funder.

**Altana (docs; items marked † confirmed by the senior review against docs)**
- Wallets are created with passkeys (`createPasskeyWallet`); the first action needs native CELO. Each passkey `execute` is a fresh assertion (one Face ID prompt). †
- Session: `calls: [{to} | {signature} | {signature,to}]` with AND semantics for `{signature,to}` †; no argument-level restriction; `spend: [{limit, period, token}]`; `expiry`. Multiple concurrent sessions. Caps can't be raised — grant a new session.
- `feeToken` defaults to native CELO and **fees are paid out of the spend cap** †. Paying fees in USDT: to verify.
- `execute` waits for confirmation, returns `CONFIRMED | PENDING | FAILED` (with `statusCode`) **and can throw `AltanaError`** with codes such as `spend_limit_exceeded`, `call_not_permitted`; revert strings are surfaced †. Relay reads the nonce at `latest`, stateless † → never run two executes for the same wallet concurrently.
- `isValidKey(user, keyId)` on the KeyStore † (Celo KeyStore `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c`; relay `https://relay.altana.network`).
- Unverified: granting a session to an externally generated address; whether reverted calls are charged relay fees; whether the spend cap counts a `transferFrom` pulled by another contract; ERC-1271/6492 signing for passkey wallets (no longer needed, §6.1).

**Market (snapshot 2026-11-27)**
- CELO ≈ $0.061, market cap ≈ $37M, >6% daily moves → CELO ≤ 30% in every preset.
- XAUt0/USDT Uniswap V3 (pool `0xbb469a28f64c72aecc7d05ca6e45b2fb1a63b4f9`): ~$183K liquidity, ~$49K daily volume. XAUt0/CELO pool is effectively empty.
- CELO is bought via CELO/USDC (0.01%) + USDC/USDT; depth not yet measured. On Celo, CELO's ERC-20 (`0x471EcE3750Da237f93B8E339c536989b8978a438`) is the native balance (transfer precompile).
- Celo gas ~100 gwei → one swap ≈ $0.002.

## 4. Approaches considered

**Product direction** (rejected): Simple Earn on Aave; group DCA club; "Gold & USD" 2-asset (kept as fallback if the CELO pool is too thin). **Chosen: self-rebalancing 3-asset portfolio with presets.**

**Onchain fund protection**
- A. Session calls Uniswap directly (CapRail-style): `recipient` is open → a leaked key loses funds.
- **B. Non-custodial guard contract (chosen)**: the session may only call `guard.rebalanceSwap`; the guard pins the recipient to the calling wallet, restricts tokens/paths, checks price against a fee-aware TWAP band, and enforces per-wallet daily limits. A pause-only guardian can stop swaps but can never move funds.
- C. Fund-holding vault: custody risk, needs audit → rejected.

**Agent runtime**
- **A. Scheduled serverless (chosen)**: `/api/tick` every 15 minutes, state in Postgres.
- B. Always-on worker: only needed for per-block reactions → not needed.

## 5. Product decisions

| Item | Value |
|---|---|
| Assets | USDT, XAUt0 (gold), CELO |
| Deposits | USDT only (warn on other tokens); plus ~1–2 CELO for fees |
| Presets (USDT/Gold/CELO) | Defensive 60/30/10 · Balanced 40/30/30 · Growth 30/40/30. No custom allocation in MVP |
| 2-asset fallback (USDT/Gold) | Defensive 70/30 · Balanced 50/50 · Growth 40/60. Used if a $50 USDT→CELO trade on the best route has > 1% price impact (decided during verification, before guard deploy) |
| CELO fee reserve | **1 CELO** kept for fees: excluded from valuation and never sold. In 2-asset mode all CELO is fee reserve |
| Trigger | Check every 15 min; rebalance when **any asset drifts > 5 percentage points** (absolute) |
| Cooldown | ≥ 1 hour between rebalances of the same portfolio; after a failed attempt, retry no sooner than 1 hour |
| Deposits | Handled by drift: new USDT makes USDT overweight → the plan only buys |
| Minimum portfolio | 30 USDT (excluding fee reserve) |
| Minimum trade | `max(2 USD, 20 × observed relay fee)` |
| Slippage | `minOut` ≤ 1% below quote; guard band vs TWAP = Σ hop fee bps + 75 bps |
| Trade size | Sized by quote impact: if QuoterV2 vs TWAP mid > 50 bps, halve the order (≤ 3 times); remainder next tick |
| Execution | All orders of one rebalance go in **one** Altana `execute` (sells first, buys funded from the sells' `minOut`) |
| Withdraw | "Withdraw to USDT": owner-signed batch of guard swaps (overweight first) → USDT, then `USDT.transfer(to)` to a checksummed address after a confirm step |
| Session | One session per portfolio; guard-only; 30-day expiry |
| App fee | $0 during the hackathon |
| Notifications | In-app activity feed (English, templated). Team gets Telegram alerts on errors. User Telegram is post-MVP |
| Platforms | Responsive web app for a global audience: mobile-first; desktop (≥ 1024 px) gets a sidebar, an onboarding stepper rail and a two-column dashboard. Same flow and copy on both |
| UX principles | Clear UI, easy-to-understand UX: plain language first (e.g. "Gold is 36% of your portfolio, target 30%"), protocol terms (TWAP, setLimits, session key, ERC-8021) only behind a "Technical details" disclosure; every main screen answers "is my money safe, what is the agent doing, what happens next"; every onboarding step has Back |
| UI language | English (global audience); clearly state XAUt0 tracks world gold, not physical or local gold (e.g. SJC); no return promises |
| First-time CELO | The team does not send funds/CELO to user wallets. Users bring a little CELO or claim it from the public hackathon faucet. If organizers confirm gas sponsorship keeps wallets "independent", the app may sponsor the first action |

## 6. Architecture

```
Browser (Next.js, passkey)
        │
Vercel: Next.js UI + /api/session-key, /api/session-key/activate, /api/portfolio, /api/holdings, /api/tick
        │                     ▲ POST every 15' (GitHub Actions cron + cron-job.org as second caller)
        ├── Neon Postgres (users, portfolios, encrypted session_keys, trades, notifications)
        └── RPC (forno / Chainstack)
                │
Celo: Altana Relay → user's Altana wallet → GUARD → Uniswap V3 SwapRouter02
      Altana KeyStore (session permissions) · ERC-8004 (agent identity) · ERC-8021 tag on every execute
Team alerts: Telegram (team chat only)
```

### 6.1 Session key lifecycle and authentication
1. `POST /api/session-key {wallet}` (no auth, rate-limited per IP and wallet): server generates a fresh keypair, seals the secret (AES-256-GCM, `SESSION_ENC_KEY`), stores it as `pending` bound to the claimed wallet, returns **only the public address**.
2. User signs with passkey: grant a session to that address with `calls: [{to: GUARD, signature: rebalanceSwap}]`, caps (§6.1.1), 30-day expiry.
3. `POST /api/session-key/activate {wallet, sessionAddress}`: server checks `isValidKey(wallet, key)` on the KeyStore; if true → session `active` and the server **issues the auth cookie** for that wallet. The grant itself is the proof of wallet ownership (no ERC-1271 dependency).
4. Pending keys that never activate are re-checked by the dashboard/tick and garbage-collected after 24 h.
5. The secret never passes through the browser and is never logged. **Fallback** if Altana can't grant to a server-generated address: generate the key in the browser, send it once over HTTPS right after the grant, never persist it in the browser.
6. Revoke / invalid / expiry: secret is deleted (`secret_enc = NULL`).

**6.1.1 Spend caps:** per portfolio token, daily cap = 50% of portfolio value at grant (in that token) + 10% buffer; a CELO cap sized for relay fees is always included.

### 6.2 Guard contract (immutable — everything here is decided before deploy)
- `rebalanceSwap(bytes path, uint256 amountIn, uint256 minOut, uint256 deadline) returns (uint256 amountOut)`.
- No recipient parameter: output always goes to `msg.sender`. Pulls `tokenIn` from `msg.sender` with SafeERC20; approves the router with `forceApprove` for exactly `amountIn`; swaps via SwapRouter02 `0x5615CDAb10dc425a742d643d949a7F474C01abc4` (`exactInput`).
- **Path rules:** 1–2 hops (length = 20 + 23k bytes); `tokenIn != tokenOut`; both endpoints are portfolio assets (USDT, XAUt0, CELO) and one endpoint is USDT; USDC only as the intermediate; every hop (pair + fee) is allowlisted; `block.timestamp <= deadline`; notional ≥ 1 USDT.
- **Pool config checked at deploy:** constructor requires `factory.getPool(a, b, fee) == pool` and `router.factory() == factory` (Uniswap V3 factory on Celo `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc`), guardian ≠ 0, window > 0, and per hop `2 × fee bps + 75 < 10000`. Deployed allowlist: direct hops only, XAUt0/USDT 3000 and CELO/USDT 100. The thin CELO/USDC pool is excluded because its TWAP is cheap to move; the 2-hop USDC logic stays in the contract, but no USDC hop is allowlisted.
- **Price check (before the swap):** chain `OracleLibrary.consult(pool, 1800)` + `getQuoteAtTick` across hops → `expectedOut`; after the swap require `amountOut ≥ expectedOut × (10000 − (Σ hop fee bps + 75)) / 10000`. Uses the Uniswap v3 `0.8` branches.
- **Notional** = `amountIn` if the path starts with USDT, else `amountOut` (path ends with USDT), in USDT units (6 dec).
- **Per-wallet limits:** `maxNotionalPerDay` and `maxSwapsPerDay` (default 24), day = `block.timestamp / 1 days`. `setLimits` called by the wallet: the first call (no limits yet) takes effect immediately; later **decreases take effect immediately, increases only after 24 h** (`pendingLimits`, `effectiveAt`). Calls revert `LimitsNotSet` until limits exist. No `minSecondsBetweenSwaps`.
- **Guardian:** an immutable address that can only `pause()` / `unpause()` swaps. It cannot move funds, change allowlists or limits.
- `nonReentrant`; holds no balance after each call; no other admin, no upgradeability.

### 6.3 One tick (`/api/tick`, `maxDuration = 300`)
1. Constant-time check of `TICK_SECRET`. If env `AGENT_PAUSED=true` → return immediately.
2. Load portfolios that are `active`, have an `active` unexpired session, are past cooldown/`next_attempt_at`, and have no unresolved `pending` trade. Lock each (atomic `UPDATE … RETURNING`, TTL 600 s). Wallets may run with bounded concurrency; orders within a wallet are strictly sequential.
3. Read balances, 30-min TWAP prices, guard limits/remaining notional (multicall). Exclude the CELO fee reserve.
4. Plan: skip if below minimum or all drifts ≤ 5 pp. Otherwise sells of overweight assets, then buys funded by USDT surplus + Σ sells' `minOut`; clip to remaining daily notional; size each order by quote impact; drop orders below the minimum trade.
5. Simulate each call (`simulateContract(guard.rebalanceSwap, { account: wallet })`) to catch guard errors for free; insert a `pending` trade row; send **one** Altana `execute` with all calls and `appCode`.
6. Classify the result:
   - Session invalid only if `isValidKey` is false, or the error is `call_not_permitted`, or the session is expired/revoked → mark `invalid`, delete secret, notify once.
   - Anything else (`PriceDeviation`, `OLD`, `DailyNotionalExceeded`, `spend_limit_exceeded`, minOut, relay errors) → trade `failed` with the error, `next_attempt_at = now + 1h`, session stays active.
7. On success: mark trades `ok` with amounts and fee, set `last_rebalance_at`, write an in-app notification. Always unlock.
8. Alert the team on Telegram when a report contains `error`, or the same failure repeats > 3 times for a portfolio.

### 6.4 Data (Neon)
- `users` (id, wallet_address unique, created_at)
- `portfolios` (id, user_id, preset, targets jsonb, status active|paused|revoked, last_rebalance_at, next_attempt_at, fail_count, locked_until, created_at)
- `session_keys` (id, portfolio_id, wallet_address, address, secret_enc nullable, expires_at, caps jsonb, status pending|active|invalid|revoked, created_at)
- `trades` (id, portfolio_id, tx_hash, asset, side, amount_in, amount_out, usd, fee_usd, reason, status pending|ok|failed, error, created_at)
- `notifications` (id, user_id, body, created_at)

### 6.5 Hackathon deliverables
- Enroll immediately to get the tag code; set `appCode` on every `execute` (agent and owner).
- Register the agent on ERC-8004 (registration file with `services`, `active: true`).
- README: relayer architecture, guard address + verified source, security model (§6.6), how to verify tags, tagged transactions, independent wallets, agent id.

### 6.6 Security model (documented in README)
| Actor | Can | Cannot |
|---|---|---|
| Owner (passkey) | Deposit, withdraw, change preset, set limits, revoke | — |
| Agent (server session key) | Call `guard.rebalanceSwap` within caps and guard limits | Move funds out, call any other function, exceed limits |
| Attacker with a session key, or with DB + `SESSION_ENC_KEY` | Swap between the wallet's own assets near TWAP | Withdraw funds. Worst-case bleed per swap ≤ Σ hop fee + 75 bps vs TWAP (≈ 1.05% on XAUt0/USDT 3000, ≈ 0.76% on CELO/USDT 100), plus any spot−TWAP gap at execution, × the daily notional cap (≈ 50% of portfolio) ≈ **0.5% of portfolio per day**. The UTC-day boundary allows 2 caps within minutes (≈ 1%). Add up to 24 relay fees/day, until the user revokes or the guardian pauses |
| Guardian | Pause / unpause swaps | Anything else |

## 7. Verification tasks (do first, before deploying the guard)
1. Altana: grant a session to an externally generated address; `{signature,to}` lock; `execute` tag readable with `@celo/attribution-tags` (check on the guard path, not only on SwapRouter); revoke; Face ID prompts needed for onboarding (`approve`×3 + `setLimits` batch + `grantSession`); `feeToken: USDT` support; are reverted calls charged; registration and relay fees; CELO needed for the first action.
2. Pools: XAUt0 address/decimals; fee tier, depth and `observe([1800,0])` success for XAUt0/USDT, CELO/USDC, USDC/USDT; $50 price impact → 3 vs 2 assets.
3. Foundry fork: `vm.deal` + CELO `transferFrom` work on a Celo fork (transfer precompile); otherwise cover CELO paths with live checks.
4. Spend cap vs `transferFrom` pulled by the guard (document in README).
5. Organizers: does gas sponsorship keep a wallet "independent"; must the ERC-8004 entry wallet be an Altana wallet.
6. Do popular exchanges support USDT and CELO withdrawals on the Celo network (deposit guide).

## 8. Tech stack
- **Frontend:** Next.js (App Router, TypeScript), Tailwind, Altana passkey wallet in the browser; responsive (mobile + desktop).
- **Backend:** Next.js API routes on Vercel (Node runtime); auth cookie signed with HMAC (`AUTH_SECRET`), issued on session activation.
- **Database:** Neon Postgres (Vercel Marketplace), Drizzle ORM + `@neondatabase/serverless` (HTTP driver).
- **Scheduler:** cron-job.org every 15 min (user decision 2026-12-02, replaces GitHub Actions as the caller; `tick.yml` kept unconfigured as a fallback). Vercel Schedules on Pro later.
- **Chain:** viem, `@altananetwork/sdk`, `@celo/attribution-tags`; RPC forno or Chainstack.
- **Contracts:** Foundry, Solidity 0.8.x, OpenZeppelin (SafeERC20, ReentrancyGuard), Uniswap v3-core/v3-periphery `0.8` branches.
- **Crypto:** Node `crypto` AES-256-GCM.
- **Alerts:** Telegram Bot API via `fetch` (team chat).
- **Tests:** Vitest (TypeScript), Foundry fork tests (Solidity).

## 9. Left to the builder
Repo layout details, UI components, migration tooling details, notification wording (within the copy rules), cron-job.org setup.

## 10. Open (needs the user)
- The named user and the first community to invite 10–20 wallets (needed by ~2 Dec).
