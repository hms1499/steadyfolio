# Live Altana registration fee: design

Date: 2026-12-06. Branch: `feat/live-altana-fee`. Status: revised after an independent senior review; awaiting user approval.
Flow (user decision): build on this branch, the user tests locally, then merge into `main` and deploy.

## Why

A user with 19.5 CELO hit "Not enough CELO for the registration: needs about 24.234412 CELO" on a first grant,
although `/deposit` had passed them at 19 CELO. Altana did not change: the SDK is still 1.2.0 (released 2026-11-23),
and the KeyStore fee is still `registrationFeeUSD = 0.5e18` ($0.50 per key). The fee is charged in CELO through a
Chainlink CELO/USD feed, and CELO fell about 23%:

| When | Block | `getRegistrationFeeInWei()` | Implied CELO price |
|---|---|---|---|
| Spike measurement | 84,233,000 | 8.456 CELO | ~$0.059 |
| Builder grant 2026-12-02 | 84,276,733 | 8.645 CELO | ~$0.058 |
| 2026-12-06 | 84,627,736 | 11.038 CELO | ~$0.045 |

The SDK sends each registration with `value = fee × 110%` (`REGISTRATION_FEE_MARGIN_PERCENT`; the excess is
refunded). A fresh wallet's first admin action is the session grant (`lib/altana/browser-setup.ts` runs
`grantSession` before the onboarding batch), and the SDK puts the root registration in front of it
(`relay.js`, `grantSession.js`): that one grant registers two keys, 2.2 × ~11.02 ≈ 24.23 CELO, which matches the
error. Every CELO amount in the app was fixed at the old price, so it is wrong now and will drift again.

## Goals

- Every CELO amount the app shows or gates on comes from the live fee: setup (deposit gate, Move, Start again),
  renewal and re-grant, the `/plan` preview, the `/approve` notes, dashboard notes.
- The CELO the agent never sells (today `CELO_KEEP = 10`) follows the live fee too (user decision: option B), so
  CELO a wallet already holds stays available for a renewal.
- A failed fee read never lets a user start a setup that would fail after the first paid registration, and never
  makes the agent sell CELO.

## Non-goals

- Detecting whether a wallet's root key is already registered (Start again / Move would then need one fee, not
  two). Setup keeps one conservative number: two registrations.
- Making the setup deposit cover the renewal reserve too (user decision 2026-12-06, option a): the deposit stays at
  the setup amount; the renewal notice 7 days before expiry asks for the CELO a renewal needs.
- Changing the guard, the SDK, the session caps formula, or `CELO_FEE_RESERVE` (relay-fee allowance, unrelated).

## Anti-goals

- A reserve below today's 10 CELO: the floor holds even when CELO rises (the reserve can fall from, say, 17 back
  toward 10, never under it).
- Showing a CELO figure that no longer matches what the SDK will ask for, or copy that promises a renewal is covered.
- Reading the fee in the browser (one server read path; the tick needs it server-side anyway).

## Approaches

- **A. Raise the fixed numbers** (setup ≥ 26, keep 13, copy "about 11 CELO"). Smallest change, agent logic untouched,
  but goes stale with the next price move. Rejected by the user.
- **B. Read the fee live everywhere, reserve included** (chosen by the user). Always matches the SDK. Touches the
  agent's money path (tick, withdraw-plan, grant caps), so it ships on a branch and is tested locally first.
- **C. Live fee for copy and gates, fixed reserve.** Offered and declined in favour of B.

## Design

### 1. Fee read and derived amounts

- `readRegistrationFee(): Promise<bigint>` in `lib/chain/reads.ts`: `publicClient.readContract` of
  `getRegistrationFeeInWei()` on `CELO.keyStoreController` (exported by `@altananetwork/sdk`,
  `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6`), with an inline one-function ABI like the KeyStore ABI already
  there. It lives in `reads.ts` because the route tests already mock that module. Callers wrap it as
  `readRegistrationFee().catch(() => null)` inside their `Promise.all`, so a revert (including a stale Chainlink
  feed) or an RPC error never fails the whole request. No cross-request cache (my call): `/api/holdings`, polled
  every 10 s, makes one extra RPC request; `readHoldings` and `readTwapPrices` use their own multicalls, so the fee
  read is not merged with them.
- `celoNeeds(feeWei: bigint | null)` in `lib/rebalance/fees.ts`: pure, unit-tested; every amount derives from it.
  Buffers are proportional, so they move with the price as the fee does (relay fees are USD-priced too):

  | Field | Formula | Today (fee 11.04) | Before (fixed) |
  |---|---|---|---|
  | `feeWei` | live fee, one registration | 11.04 | ~8.5 |
  | `setupFeeWei` | `fee × 2` (what a first setup actually pays; the 10% margin is refunded) | 22.08 | 8.5 (wrong) |
  | `renewWei` | `fee × 120%` (one registration plus margin and gas) | 13.25 | 9.5 |
  | `setupWei` | `fee × 240%` (two registrations plus margin and gas) | 26.50 | 19 |
  | `keepWei` | `max(10 CELO, ceilToWholeCelo(renewWei × 125%))` | 17 | 10 |

  The 125% on the reserve absorbs a further ~20% CELO drop before a renewal up to 30 days out (my call). Rounding
  the reserve up to whole CELO keeps it from changing every oracle round and makes the copy readable.
  With `feeWei = null`, `celoNeeds` returns `null` and callers apply the failure rule below.
- `lib/config.ts`: `CELO_KEEP` becomes `CELO_KEEP_FLOOR` (10 CELO); `ONBOARDING_CELO` and `GRANT_FEE_CELO` are
  removed; `RENEW_CELO` goes from `app/dashboard/summary.ts`.

### 2. `investable` takes the reserve

`investable(h, keepWei)` in `lib/rebalance/weights.ts`: required argument, no default, so the compiler finds every
caller. Callers: `app/api/holdings`, `app/api/portfolio`, `app/api/withdraw-plan`, `app/api/session-key` and
`capsFor` (`lib/altana/client.ts`, new parameter), `lib/agent/tick.ts`, `app/dashboard/mix-preview.tsx`, and
`afterSetup` (`lib/rebalance/preview.ts`), which becomes `afterSetup(h, setupFeeWei, keepWei)`: it subtracts the two
registrations a first setup pays (today it subtracts one `GRANT_FEE_CELO`, the same bug as the deposit gate).

The tick's existing clamp stays: CELO sold is capped by the grant-time CELO cap minus `CELO_FEE_RESERVE`
(`lib/agent/tick.ts:78-81`), so a larger reserve can only make the agent sell less CELO.

### 3. One failure rule

When the fee read fails (`celoFees: null`), **all CELO counts as kept**: `keepWei = holdings.CELO`, so investable
CELO is 0. The agent sells no CELO and keeps trading the other assets. Applied the same way in:

| Where | On a failed read |
|---|---|
| `GET /api/holdings`, `GET /api/portfolio` | 200, `celoFees: null`, totals and weights without CELO |
| `/api/withdraw-plan` GET/POST | plans as usual, sells no CELO |
| tick | trades as usual, sells no CELO; no retry and no alert (a stale feed must not stop rebalancing or alert per portfolio) |
| `POST /api/session-key` | **503** "Altana fee unavailable, try again": grant caps last 30 days, and the grant itself would fail |
| `/deposit` gate, `moveBlocker` | **closed**, with "Couldn't read Altana's fee, retrying…" (the holdings poll retries) |
| copy | USD wording (section 4) |

Tick: `runTick` reads the fee once, after the `paused` check and only when `getRunnablePortfolios` returned rows,
and passes `celoNeeds(fee)` to `runOne`. `TickDeps.reads` gains `readRegistrationFee`, wired in
`app/api/tick/route.ts`.

API responses gain `celoFees: { feeWei, setupFeeWei, renewWei, setupWei, keepWei } | null`, decimal strings like
`holdings`.

### 4. UI and copy

- **Live figures** (from `celoFees`; CELO shown to one decimal, rounded up, with "about"):
  - `/deposit` (`app/deposit/page.tsx:47`, `:53`): "Add at least {setupWei} CELO. Setup pays about {setupFeeWei}
    CELO in two one-time Altana registration fees ($0.50 each)." The row reads `CELO ≥ {setupWei}`; `depositOk`
    compares against `setupWei`. The "never sells your first 10 CELO, so access can be renewed later" promise goes
    (option a); instead: "Before access ends, the dashboard tells you how much CELO a renewal needs."
  - `/approve` (`app/approve/page.tsx:101`, `:112`): "Sell CELO above the {keepWei} CELO it keeps for renewal
    fees"; "Setup pays Altana about {setupFeeWei} CELO". `/approve` re-checks `depositOk` as today.
  - `/plan` preview (`app/plan/preview.tsx:26`, `:47`): `afterSetup(h, setupFeeWei, keepWei)`; "{keepWei} CELO
    stays aside for renewal fees and is not invested."
  - Dashboard:
    - `app/dashboard/page.tsx:120`: the `celoKept > 10` split uses `keepWei` (null: all CELO shown as kept).
    - `accessNotice` (`summary.ts:167`): "Renewing costs about {feeWei} CELO, so keep about {renewWei} CELO…".
    - `moveBlocker` (`summary.ts:177`): uses `setupWei` and `setupFeeWei`.
    - `actions.tsx` notes on Start again (`:232`), Move (`:235`), Grant access again (`:238`), Renew (`:381`,
      `:384`), Stop (`:390`) and Send CELO (`:348`) take `feeWei` / `renewWei` / `setupWei`.
    - `mix-preview.tsx` uses `keepWei`.
  - The "Sold the CELO above the … kept for fees" activity line (`summary.ts:141`) drops the number ("Sold CELO
    above the amount kept for renewal fees"): past trades used past reserves.
- **USD wording, no live read** (static or future-dated text): landing `app/page.tsx` (hero step `:25`, FAQ `:37`,
  costs row `:54`; the `celo` / `celoUsd` constants go), `app/_landing/how-it-works.tsx:15` coin chip ("CELO for
  fees"), the onboarding sheet `app/_components/shell.tsx:49`, the activity footnote `app/dashboard/page.tsx:203`,
  and the renewal `.ics` (`lib/notify/calendar.ts:22`). Wording: "two one-time Altana registration fees of $0.50
  each, paid in CELO" / "Altana's $0.50 registration fee, paid in CELO; the dashboard shows the CELO amount".

### 5. Tests (TDD)

- New: `tests/rebalance/fees.test.ts` for `celoNeeds`: today's fee gives the table values; the 10 CELO floor when
  the fee is low; whole-CELO rounding; `null` in, `null` out.
- Update:
  - `tests/rebalance/weights.test.ts`, `plan.test.ts`, `preview.test.ts` (two fees subtracted), `config.test.ts`
    (the `CELO_KEEP` assertion at `:30`).
  - `tests/altana/client.test.ts` (`capsFor` reserve parameter).
  - `tests/app/deposit-gate.test.ts` (live threshold; null keeps the gate closed).
  - `tests/app/dashboard-summary.test.ts` (`accessNotice` and `moveBlocker` from `celoFees`; null fallback).
  - `tests/notify/calendar.test.ts` (USD wording).
  - `tests/api/session-key.test.ts` (503 on a failed read), `withdraw-plan.test.ts` and `portfolio.test.ts` (no CELO
    sold / null on a failed read), `tests/api/tick.test.ts` and the tick unit tests (fee read skipped when paused or
    no rows; failed read: other assets trade, no CELO sold, no retry; reserve from the live fee).
- Checks before the user's local test: `npm test`, `npm run lint`, `npm run build`, and a read-only script that
  prints `celoNeeds(await readRegistrationFee())` against mainnet.

### 6. Local test (user), then merge and deploy

- `npm run dev` reads mainnet (read-only). Keep `AGENT_PAUSED=true` in `.env.local`: the local app may share the
  production database, and its tick would otherwise act on real portfolios.
- What to check: `/deposit` shows ~26.5 CELO and blocks the 19.5 CELO wallet; with at least that it passes and the
  grant succeeds; the dashboard renewal and Send-CELO notes show ~13.3 and the reserve ~17; withdraw max excludes
  the reserve.
- After the user's OK: merge into `main`, deploy from a clean `git archive` export as usual, update `docs/HANDOFF.md`.

## Left to the builder

- Exact copy strings within the wording above.

## Calls made without the user (check these)

1. Reserve = `max(10, ceil(fee × 120% × 125%))` CELO: 17 CELO today, never below 10.
2. Proportional buffers: renewal `fee × 120%`, setup `fee × 240%` (26.5 CELO today, up from the 24.2 the SDK asks
   for, so a ~9% CELO drop between deposit and grant still passes).
3. Failed fee read: all CELO kept (no CELO sold, other assets trade); session-key 503; deposit gate and Move closed.
4. Setup always assumes two registrations, even for a wallet whose root key exists (Start again / Move).
5. Static and future-dated text uses "$0.50 per registration, paid in CELO" instead of a CELO number.
6. No cache on the fee read.
