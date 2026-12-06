# Live Altana registration fee: design

Date: 2026-12-06. Branch: `feat/live-altana-fee`. Status: draft, awaiting user approval.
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
refunded), and a fresh wallet registers two keys (root + session): 11.038 × 2.2 ≈ 24.28 CELO, which matches the
error. Every CELO amount in the app was fixed at the old price, so it is wrong now and will drift again.

## Goals

- Every CELO amount the app shows or gates on comes from the live fee: setup (deposit gate, Move, Start again),
  renewal and re-grant, the `/plan` preview, the `/approve` note, dashboard notes.
- The CELO the agent never sells (today `CELO_KEEP = 10`) follows the live fee too (user decision: option B), so a
  wallet keeps enough CELO to renew.
- A failed fee read never lets a user start a setup that would fail after the first paid registration, and never
  makes the agent sell CELO it should keep.

## Non-goals

- Detecting whether a wallet's root key is already registered (Start again / Move would then need one fee, not two).
  Setup keeps one conservative number: two registrations.
- Changing the guard, the SDK, the session caps formula, or `CELO_FEE_RESERVE` (relay-fee allowance, unrelated).
- Paying the fee in another token (KeyStore takes native CELO only).

## Anti-goals

- Lowering today's reserve: when CELO rises, the agent must not start selling CELO it keeps today.
- Showing a CELO figure that no longer matches what the SDK will ask for.
- Reading the fee in the browser (one server read path; the tick needs it server-side anyway).

## Approaches

- **A. Raise the fixed numbers** (setup ≥ 26, keep 13, copy "about 11 CELO"). Smallest change, agent logic untouched,
  but goes stale with the next price move. Rejected by the user.
- **B. Read the fee live everywhere, reserve included** (chosen by the user). Always matches the SDK. Touches the
  agent's money path (tick, withdraw-plan, grant caps), so it ships on a branch and is tested locally first.
- **C. Live fee for copy and gates, fixed reserve.** Middle ground; offered and declined in favour of B.

## Design

### 1. One fee module: `lib/chain/fees.ts`

- `readRegistrationFee(): Promise<bigint>`: `publicClient.readContract` of `getRegistrationFeeInWei()` on
  `CELO.keyStoreController` (exported by `@altananetwork/sdk`, `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6`), inline
  one-function ABI (same pattern as the KeyStore ABI in `lib/chain/reads.ts`). It goes through the shared
  `publicClient`, so callers that `Promise.all` it with other reads keep multicall batching. On revert or RPC error
  it throws `FeeUnavailableError` (new, next to `OracleUnavailableError`).
- `celoNeeds(feeWei: bigint)`: pure, unit-tested; every number derives from it:

  | Field | Formula | Today (fee 11.038) | Before (fixed) |
  |---|---|---|---|
  | `feeWei` | live fee | 11.04 | ~8.5 |
  | `renewWei` | `fee × 110% + 0.2 CELO` (one registration at send time, plus gas) | 12.34 | 9.5 |
  | `setupWei` | `fee × 220% + 0.5 CELO` (two registrations) | 24.78 | 19 |
  | `keepWei` | `max(10 CELO, ceilToWholeCelo(renewWei × 125%))` | 16 | 10 |

  The 0.2 / 0.5 CELO buffers keep the margins the old constants had over the old fee (9.5 vs 9.3, 19 vs 18.6).
  The 125% on the reserve absorbs a further ~20% CELO drop before a renewal 30 days out (my call). The 10 CELO
  floor is today's reserve, so the reserve only ever grows (anti-goal). Rounding to whole CELO stops the reserve
  from jittering every oracle round, which would otherwise free tiny CELO amounts to sell.
- `lib/config.ts`: `CELO_KEEP` becomes `CELO_KEEP_FLOOR` (10 CELO); `ONBOARDING_CELO` and `GRANT_FEE_CELO` are
  removed; `RENEW_CELO` goes from `app/dashboard/summary.ts`.

### 2. `investable` takes the reserve

`investable(h, keepWei)` in `lib/rebalance/weights.ts`: required argument, no default, so every caller has to pass the
live reserve. Callers: `app/api/holdings`, `app/api/portfolio`, `app/api/withdraw-plan`, `app/api/session-key` and
`capsFor` (`lib/altana/client.ts`, new parameter), `lib/agent/tick.ts`, `app/dashboard/mix-preview.tsx`,
`afterSetup` (`lib/rebalance/preview.ts`, which also replaces `GRANT_FEE_CELO` with the live `feeWei`).

### 3. Server reads and failure handling

| Where | Read | If the fee read fails |
|---|---|---|
| `GET /api/holdings` | `Promise.all` with holdings and prices | 200 with `celoFees: null`; `totalUsd` computed with the reserve at all CELO (CELO counted as kept) |
| `GET /api/portfolio` | same `Promise.all` | 200 with `celoFees: null`; same reserve fallback |
| `/api/withdraw-plan` GET/POST | same `Promise.all` | 503 "Altana fee unavailable, try again", like the oracle 503 |
| `POST /api/session-key` | before `capsFor` | 503, no session created |
| tick (`runOne`) | read once per tick in `runTick`, passed to `runOne` | each portfolio goes through the existing `retry("oracle_unavailable", "registration fee unavailable")` path: no trade, retried with the existing backoff |

The API response adds `celoFees: { feeWei, renewWei, setupWei, keepWei } | null`, decimal strings like `holdings`.
`TickDeps.reads` gains `readRegistrationFee` so tick tests can inject it.

### 4. UI

- **Live figures** (from `celoFees`, formatted to one decimal, with "about"):
  - `/deposit`: step text "Add at least {setup} CELO…" and the `CELO ≥ {setup}` row; `depositOk` compares against
    `setupWei`. With `celoFees: null` the CELO row shows "Couldn't read Altana's fee, retrying…" and the gate stays
    closed (the holdings poll retries it): a setup that fails after the first paid registration costs the user ~11 CELO.
  - `/approve` note: "The grant costs about {fee} CELO."; `/approve` re-checks `depositOk` as today.
  - `/plan` preview: `afterSetup(h, feeWei, keepWei)`.
  - Dashboard: renewal notice (`renewNotice`), `moveBlocker` (uses `setupWei`), and the notes on Start again, Move,
    Grant access again, Renew, Stop, and "Keep about … CELO" under Send CELO; `mix-preview` uses `keepWei`.
    With `celoFees: null`: the notes fall back to the USD wording below and `moveBlocker` blocks with a retry message.
  - The "Sold the CELO above the … kept for fees" activity line drops the number ("Sold CELO above the amount kept
    for renewal fees"): past trades used past reserves.
- **USD wording, no live read** (static or future-dated text): landing (`app/page.tsx`: hero step, FAQ line and
  costs row; `celo`/`celoUsd` constants go), `app/_landing/how-it-works.tsx` coin chip, the onboarding sheet in
  `app/_components/shell.tsx`, the activity footnote in `app/dashboard/page.tsx`, and the renewal `.ics`
  (`lib/notify/calendar.ts`). Wording: "two one-time Altana registration fees of $0.50 each, paid in CELO" /
  "Altana's $0.50 registration fee, paid in CELO; the dashboard shows the CELO amount". The landing chip shows
  "CELO for fees" instead of a number.

### 5. Tests (TDD)

- New: `tests/chain/fees.test.ts` for `celoNeeds` (today's fee → table values; floor when the fee is low; whole-CELO
  rounding; buffers).
- Update: `tests/rebalance/weights.test.ts`, `plan.test.ts`, `preview.test.ts`, `config.test.ts`,
  `tests/app/deposit-gate.test.ts` (live threshold, null closes the gate), `tests/app/dashboard-summary.test.ts`
  (renewal and Move text from `celoFees`, null fallback), `tests/notify/calendar.test.ts` (USD wording),
  `tests/api/session-key.test.ts`, `withdraw-plan.test.ts`, `portfolio.test.ts` (fee in the response, 503 / null on
  a failed read), and the tick tests (fee failure → retry, no trade; reserve from the live fee).
- Checks before the user's local test: `npm test`, `npm run lint`, `npm run build`, and a read-only script that
  prints `celoNeeds(readRegistrationFee())` against mainnet.

### 6. Local test (user), then merge and deploy

- `npm run dev` reads mainnet (read-only). Keep `AGENT_PAUSED=true` in `.env.local`: the local app may share the
  production database, and its tick would otherwise act on real portfolios.
- What to check: `/deposit` shows ~24.8 CELO and blocks the 19.5 CELO wallet; with ≥ setup it passes and the grant
  succeeds; the dashboard renewal and Send-CELO notes show ~12.3 and the reserve ~16; withdraw max excludes the reserve.
- After the user's OK: merge into `main`, deploy from a clean `git archive` export as usual, update `docs/HANDOFF.md`.

## Left to the builder

- Exact copy strings within the wording above; how the one-decimal CELO figures are rounded for display (round up).
- Whether `readRegistrationFee` is cached per request; no cross-request cache (the fee moves every oracle round).

## Calls made without the user (check these)

1. Reserve = `max(10, ceil(renew × 125%))` CELO: 16 CELO today, never below today's 10.
2. Fee read failure: tick skips through the oracle-retry path; deposit gate and Move stay closed; withdraw and
   session-key return 503; display falls back to USD wording.
3. Setup always assumes two registrations, even for a wallet whose root key exists (Start again / Move).
4. Static and future-dated text uses "$0.50 per registration, paid in CELO" instead of a CELO number.
