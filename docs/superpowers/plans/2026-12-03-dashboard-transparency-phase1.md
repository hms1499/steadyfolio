# Dashboard transparency, phase 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show on `/dashboard` every number a user needs to trust and control the agent: limit used of total, guard
token approvals (and remove leftovers after Stop), times with zone, next/late check, token amounts per trade, total
fees, one guard explanation, a phone header that fits, and what a withdrawal sells.

**Architecture:** `GET /api/portfolio` gains four fields read in the same request (guard limit totals, allowances,
summed fees, next check time). Pure text helpers live in `app/dashboard/summary.ts` (tested); `page.tsx` and
`actions.tsx` render them. The tick's due-time rule moves to one shared pure function so the API and the tick agree.

**Tech Stack:** Next.js 16 (client components, Cache Components on), viem multicall, drizzle (PGlite in tests), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-dashboard-transparency-design.md` (phase 1 = items 1–7, 10–12)

## Global Constraints

- UI copy in English; never promise returns; no guard change; no new dependency.
- Every owner transaction goes through the existing tagged builders (`buildStopCalls` etc.), never raw calls.
- Client render must not read the clock: use the page's `now` state (set when data arrives), as today.
- Before touching Next.js code, read the relevant page in `node_modules/next/dist/docs/`.
- If `tsc`/build fails on `* 2.ts` files under `.next/types` (iCloud duplicates): `find .next -name "* [0-9].*" -delete`.
- Commands: `npm test`, `npm run lint`, `npm run build`. One commit per task, prefix `feat(dashboard): …` (or
  `refactor(agent): …` for Task 1), ending with the `Co-Authored-By` line.
- Deviation from the spec, decided here: the "Remove permissions" warning shows only for a stopped (`revoked`)
  portfolio. With an expired session and no Stop nobody can call the guard for this wallet, and "Grant access again"
  re-approves anyway, so a warning there would contradict the next step.

## Review Focus

1. Allowance read fails, or `GUARD_ADDRESS` unset: `approvals: null`, dashboard renders, no warning, no button (Task 2).
2. Cooldown, retry backoff or a pending trade must never read as "check late" (Task 7).
3. Old, pending or failed trade rows with `amountOut = null` keep the USD wording (Task 8).
4. Legacy (guard v1) wallet: allowances are read for USDT, XAUT0, CELO against `GUARD_V1`, so Remove permissions
   clears the right guard (Task 2 test; Task 4 uses `p.guard`).
5. Limits not set (legacy, or `dailyNotionalUsd` 0): allowance row hidden, no division by zero (Task 3).

## File Structure

- Create `lib/agent/due.ts`: `dueAt` (tick + API).
- Modify `lib/agent/tick.ts`: use `dueAt`.
- Modify `lib/chain/reads.ts`: `readGuardLimits` totals; `toApprovals`, `readAllowances`.
- Modify `lib/chain/path.ts`: `pathAsset`.
- Modify `lib/db/repo.ts`: `feesUsd`.
- Modify `app/api/portfolio/route.ts`: new fields.
- Modify `app/dashboard/summary.ts`: types + helpers; `app/dashboard/page.tsx`, `app/dashboard/actions.tsx`: render.
- Modify `app/globals.css`: `.wide-only`.
- Tests: `tests/agent/due.test.ts` (new), `tests/chain/allowances.test.ts` (new), `tests/chain/path.test.ts`,
  `tests/api/portfolio.test.ts`, `tests/api/withdraw-plan.test.ts`, `tests/agent/tick.test.ts`,
  `tests/app/dashboard-summary.test.ts`.

---

### Task 1: Shared due-time rule

**Files:** Create `lib/agent/due.ts`; Modify `lib/agent/tick.ts:74-76`; Test `tests/agent/due.test.ts`

**Interfaces:**
- Produces: `export const CHECK_MS = 15 * 60_000;`
  `export function dueAt(p: { createdAt: Date; nextAttemptAt: Date | null; lastRebalanceAt: Date | null; lastCheckedAt: Date | null }): number`
  = max(createdAt, nextAttemptAt ?? 0, lastRebalanceAt + `RULES.cooldownSec`·1000, lastCheckedAt + `CHECK_MS`), in ms.

- [ ] **Step 1: Failing tests** in `tests/agent/due.test.ts`, `describe("dueAt")`:
  - only `createdAt` set → `createdAt.getTime()`
  - `lastCheckedAt` 10:00, rebalance null → 10:15
  - `lastRebalanceAt` 10:00 and `lastCheckedAt` 10:05 → 11:00 (cooldown wins)
  - `nextAttemptAt` 12:00 later than the others → 12:00
- [ ] **Step 2:** `npx vitest run tests/agent/due.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement `dueAt` in `lib/agent/due.ts`; in `tick.ts` replace the inline `Math.max(...)` with `dueAt(p)`.
- [ ] **Step 4:** `npx vitest run tests/agent` → PASS (existing tick tests unchanged and green).
- [ ] **Step 5:** Commit `refactor(agent): share the tick's due-time rule`.

### Task 2: API fields (limit totals, approvals, fees, next check)

**Files:** Modify `lib/chain/reads.ts`, `lib/db/repo.ts`, `app/api/portfolio/route.ts`, `app/dashboard/summary.ts`
(types only); Test `tests/chain/allowances.test.ts` (new), `tests/api/portfolio.test.ts`; update fixtures in
`tests/api/withdraw-plan.test.ts`, `tests/agent/tick.test.ts`, `tests/app/dashboard-summary.test.ts`.

**Interfaces:**
- Consumes: `dueAt` (Task 1).
- Produces:
  - `readGuardLimits(wallet)` also returns `dailyNotionalUsd: number` (`maxN / 1e6`) and `maxSwaps: number`.
  - `export const UNLIMITED = 2n ** 128n;`
    `export type Approval = { asset: AssetId; raw: string; unlimited: boolean };`
    `export function toApprovals(assets: AssetId[], results: { status: "success" | "failure"; result?: bigint }[]): Approval[] | null`
    (any failure → `null`; `unlimited = raw >= UNLIMITED`).
    `export async function readAllowances(wallet: Hex, guard: Hex, assets: AssetId[]): Promise<Approval[] | null>`
    (one `publicClient.multicall` of `allowance(wallet, guard)`, `allowFailure: true`; a thrown error → `null`).
  - `repo.feesUsd(portfolioId: string): Promise<number>`: SQL `coalesce(sum(fee_usd), 0)` over `status = 'ok'`.
  - Response fields: `limits.dailyNotionalUsd`, `limits.maxSwaps`, `approvals: Approval[] | null`, `feesUsd: number`,
    `nextCheckAt: string` (ISO of `dueAt(portfolio)`).
  - Client types in `summary.ts`: `Portfolio` gains those fields; `Trade` gains `amountIn: string; amountOut: string | null`.
- Route rule: assets = legacy ? `["USDT", "XAUT0", "CELO"]` : `GUARD_TOKENS`; guard = legacy ? `GUARD_V1` :
  `process.env.GUARD_ADDRESS`; no guard → `approvals: null`. Read after `legacy` is known (it needs session + limits).

- [ ] **Step 1: Failing tests.**
  - `tests/chain/allowances.test.ts`, `describe("toApprovals")`: `maxUint256` → `unlimited: true`;
    `UNLIMITED - 1n` → `false`; `0n` → `{ raw: "0", unlimited: false }`; one `failure` → `null`.
  - `tests/api/portfolio.test.ts`: add `readAllowances: vi.fn(async () => [])` to the `reads` mock and the new
    `readGuardLimits` fields to its default. New `it`s:
    - "returns limit totals, fees and the next check": insert two `ok` trades with `fee_usd` 0.004 and 0.01 plus one
      `failed` with 0.5 → `feesUsd` ≈ 0.014; `limits.dailyNotionalUsd` and `maxSwaps` echo the mock; `nextCheckAt` is ISO.
    - "reads approvals on the current guard" (`GUARD_ADDRESS` stubbed): `readAllowances` called with
      `(W, GUARD_ADDRESS, GUARD_TOKENS)`; response carries its result.
    - "reads v1 approvals for a legacy wallet": legacy setup as in the existing legacy test → called with
      `(W, GUARD_V1, ["USDT", "XAUT0", "CELO"])`.
    - "approvals null when the read fails": mock resolves `null` → 200 with `approvals: null`.
- [ ] **Step 2:** `npx vitest run tests/chain/allowances.test.ts tests/api/portfolio.test.ts` → FAIL.
- [ ] **Step 3:** Implement reads, repo and route as in Interfaces; add the new fields to every typed
  `readGuardLimits` mock and to `base()` in `dashboard-summary.test.ts` (`approvals: null, feesUsd: 0,
  nextCheckAt: "2026-12-01T14:15:00Z"`, limits `dailyNotionalUsd: 16.18, maxSwaps: 24`) and `trade()`
  (`amountIn: "0", amountOut: null`).
- [ ] **Step 4:** `npm test` → all PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5:** Commit `feat(dashboard): portfolio API returns limit totals, approvals, fees, next check`.

### Task 3: Daily allowance, used of total (item 1)

**Files:** Modify `app/dashboard/summary.ts`, `app/dashboard/page.tsx:199`; Test `tests/app/dashboard-summary.test.ts`

**Interfaces:**
- Produces: `export function allowanceText(l: Portfolio["limits"]): { text: string; usedShare: number } | null`
  (null when `!limitsSet || dailyNotionalUsd <= 0`).

- [ ] **Step 1: Failing test** `describe("allowanceText")`:
  `{ remainingNotionalUsd: 14.38, dailyNotionalUsd: 16.18, swapsLeft: 22, maxSwaps: 24, limitsSet: true }` →
  `{ text: "$1.80 of $16.18 used · 22 of 24 swaps left", usedShare: ≈0.111 }`; `limitsSet: false` → `null`;
  `dailyNotionalUsd: 0` → `null`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement (use `usd` from `../_components/data`). In the Agent card, the "Trade allowance left today"
  row becomes "Trade allowance today": the text, then a `.meter` whose `<i>` width is `usedShare · 100%`
  (`aria-hidden`; the text carries the meaning). Row hidden when `null` or no session. The reset part comes in Task 5.
- [ ] **Step 4:** `npx vitest run tests/app` → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): show the daily allowance used of total`.

### Task 4: Token permissions and Remove permissions (item 2)

**Files:** Modify `app/dashboard/page.tsx` (Agent card), `app/dashboard/actions.tsx` (status part); no new pure logic.

**Interfaces:**
- Consumes: `Portfolio.approvals` (Task 2), `buildStopCalls` (`lib/altana/client.ts`), `TOKENS`.
- Produces: `OwnerActions` prop `approvals: Approval[] | null`.

- [ ] **Step 1: Agent card (not stopped).** Visible block under the can/can't rows: "The guard can move these tokens,
  only through capped swaps:" then one row per approval with `raw > 0`: `<ASSET_LABEL> · unlimited` or the amount
  (`formatUnits` with the token's decimals). Spender line: guard short address linked to
  `https://celoscan.io/address/<guard>#code`. `approvals === null` → "Couldn't read token permissions right now."
- [ ] **Step 2: Stopped.** Replace the fixed "Access revoked … the guard can't move your tokens." with:
  all `raw === "0"` → "Access revoked. The agent can't act in your wallet. Guard permissions removed on all tokens ✓";
  `approvals === null` → "Access revoked. The agent can't act in your wallet." (no claim about approvals);
  any non-zero → keep the first sentence and let the status part warn (Step 3).
- [ ] **Step 3: Status part, stopped with leftovers.** Above "Start again": a `.note` "The guard can still move
  <labels>. Nobody can use this without a new grant, but you can remove it now (one passkey confirmation)." and
  `go("Remove permissions", clear)`, where `clear = run(...)`: `setBusy("Remove the guard's permission to move your tokens.")`,
  `confirmed(await client.execute({ wallet: w, signer, calls: buildStopCalls({ guard: p.guard, tokens: leftovers.map(a => TOKENS[a].address) }) }))`,
  returns "Guard permissions removed." Missing `p.guard` → throw "Guard address unknown" (as `revokeAccess`).
- [ ] **Step 4:** `npm run lint && npm run build` → clean. Playwright (mock, stopped + `approvals` with one non-zero)
  shows the warning and button; all-zero shows ✓.
- [ ] **Step 5:** Commit `feat(dashboard): show guard token permissions and remove leftovers after stop`.

### Task 5: Times with zone and relative reset (item 3)

**Files:** Modify `app/dashboard/summary.ts` (incl. `statusLine` at :57), `app/dashboard/page.tsx:19,199-200`;
Test `tests/app/dashboard-summary.test.ts`

**Interfaces:**
- Produces: `export const when: (iso: string | null) => string` (moved from `page.tsx`, adds
  `timeZoneName: "shortOffset"`, "never" for null); `export function resetText(now: number): string`.

- [ ] **Step 1: Failing tests:** `when("2026-12-30T14:16:00Z")` matches `/^Dec \d+, \d\d:\d\d [AP]M GMT/`;
  `resetText(Date.parse("2026-12-01T18:48:00Z"))` → `"in 5 h 12 min (00:00 UTC)"`;
  `resetText(Date.parse("2026-12-01T14:00:00Z"))` → `"in 10 h (00:00 UTC)"`;
  `resetText(Date.parse("2026-12-01T23:48:00Z"))` → `"in 12 min (00:00 UTC)"`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; `page.tsx` imports `when`; the allowance row appends `· resets ${resetText(now)}`;
  the "used today" status line (`statusLine`, `no_notional_left`) says "after it resets ${resetText(now)}" (update
  its existing regex test).
- [ ] **Step 4:** `npx vitest run tests/app` → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): show time zones and time to the daily reset`.

### Task 6: Paused keeps the access clock running (item 4)

**Files:** Modify `app/dashboard/summary.ts:49`; Test `tests/app/dashboard-summary.test.ts`

- [ ] **Step 1: Failing test:** paused portfolio with `session.expiresAt: "2026-12-31T13:53:31Z"` → text
  `"Paused. The agent is not trading until you resume it. Access still ends on Dec 31; pausing doesn't extend it."`;
  paused with `session: null` → `"Paused. The agent is not trading until you resume it."`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement with `toLocaleDateString("en-US", { month: "short", day: "numeric" })`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): say pausing doesn't extend access`.

### Task 7: Next check and late check (item 5)

**Files:** Modify `app/dashboard/summary.ts`, `app/dashboard/page.tsx:59,112`; Test `tests/app/dashboard-summary.test.ts`

**Interfaces:**
- Consumes: `Portfolio.nextCheckAt` (Task 2), `checkedText`, `CHECK_MINUTES`.
- Produces: `export function checkStatus(d: Portfolio, now: number): { text: string; late: string | null }`.
  `text` = `checkedText(...)` + ` · next by HH:MM`, where HH:MM is `max(nextCheckAt, now)` rounded up to the next
  15-minute boundary (`clock`). `late` (only when `isRunning(d)`, no pending trade and
  `now > nextCheckAt + 2 × CHECK_MINUTES`) = `"The agent hasn't checked your portfolio since ${clock(lastChecked ?? nextCheckAt)}. Your funds are safe in your wallet; it trades again when checks resume."`.

- [ ] **Step 1: Failing tests** (`NOW` 14:00Z):
  - `nextCheckAt` 14:05Z, last check 13:50Z → text matches `/^Checked 10 min ago · next by /`, `late: null`.
  - cooldown: `lastCheckedAt` 13:10Z, `nextCheckAt` 14:20Z (rebalanced 13:20Z) → `late: null`.
  - `nextCheckAt` 13:20Z, last check 13:05Z → `late` matches `/^The agent hasn't checked your portfolio since /`.
  - same but a `pending` trade → `late: null`; same but paused → `late: null`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; status bar uses `checkStatus(...).text`; when `late`, the chip shows `["warn", "CHECK LATE"]`
  and a `.note` row under the status sentence shows `late`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): show the next check and warn when checks stop`.

### Task 8: What each trade exchanged (item 6)

**Files:** Modify `app/dashboard/summary.ts`, `app/dashboard/page.tsx:24,140,176`; Test `tests/app/dashboard-summary.test.ts`

**Interfaces:**
- Produces: `export const TICKER` (moved from `page.tsx`);
  `export function fmtToken(raw: bigint | string, asset: AssetId): string` (`formatUnits` with `TOKENS[asset].decimals`,
  then `toLocaleString("en-US", { maximumSignificantDigits: 6 })`; USDT with 2 decimals);
  `export function legText(t: Trade): string`.

- [ ] **Step 1: Failing tests:**
  - `fmtToken(1n, "WBTC")` → `"0.00000001"`; `fmtToken(1_800_000n, "USDT")` → `"1.80"`.
  - sell gold ok: `{ side: "sell", asset: "XAUT0", amountIn: "470", amountOut: "1800000" }` →
    `"Sold 0.00047 Gold (XAUt0) for 1.80 USDT"`.
  - buy bitcoin ok: `{ side: "buy", asset: "WBTC", amountIn: "1800000", amountOut: "720" }` →
    `"Bought 0.0000072 Bitcoin (WBTC) for 1.80 USDT"`.
  - CELO sell → `"Sold 2.4 CELO for 1.20 USDT"` (no ticker suffix).
  - `amountOut: null` (pending/failed/old) → `"Sold $1.80 of Gold"` (today's wording).
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; activity legs render `legText(t)`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): show token amounts for each trade`.

### Task 9: Costs so far (item 7)

**Files:** Modify `app/dashboard/page.tsx:163-184`

- [ ] **Step 1:** Activity bar: `${n} rebalance(s)` plus ` · fees ${feeText(data.feesUsd)}` when `feesUsd > 0`.
- [ ] **Step 2:** After the trade rows (when any): `<p className="pad muted fine">Network fees are paid in USDT from your
  wallet. Each access grant also paid Altana about 8.5 CELO, not included here.</p>`.
- [ ] **Step 3:** `npm run lint && npm run build` → clean.
- [ ] **Step 4:** Commit `feat(dashboard): show total network fees`.

### Task 10: One guard explanation (item 10)

**Files:** Modify `app/dashboard/page.tsx:119-122`

- [ ] **Step 1:** Replace the status card's three-line `+` row with one line:
  `Swap-only access · ${usd(remaining)} left today · ends in ${n} days · ` + link `Verify guard ↗` (same href).
  Without limits set: `Swap-only access · ends in ${n} days · Verify guard ↗`. The Agent card keeps the full rules.
- [ ] **Step 2:** `npm run lint && npm run build` → clean.
- [ ] **Step 3:** Commit `feat(dashboard): one-line access summary on the status card`.

### Task 11: Phone header chip (item 11)

**Files:** Modify `app/dashboard/page.tsx:89`, `app/globals.css`

- [ ] **Step 1:** Chip content `{short(address)}<span className="wide-only"> · Switch</span>`; `aria-label` unchanged.
- [ ] **Step 2:** CSS `@media (max-width: 479px) { .wide-only { display: none; } }`.
- [ ] **Step 3:** Playwright at 390 px: chip and theme toggle on one line (same `top` within 2 px).
- [ ] **Step 4:** Commit `fix(dashboard): wallet chip fits the phone header`.

### Task 12: Withdraw review lists each sell (item 12)

**Files:** Modify `lib/chain/path.ts`, `app/dashboard/actions.tsx:233-237`; Test `tests/chain/path.test.ts`

**Interfaces:**
- Consumes: `fmtToken` (Task 8).
- Produces: `export function pathAsset(path: Hex): AssetId | null` (first 20 bytes, case-insensitive match on
  `TOKENS` excluding USDC).

- [ ] **Step 1: Failing tests:** `pathAsset(encodePath([XAUT0, USDT], [500]))` → `"XAUT0"`; a path starting with an
  unknown address → `null`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; the review card replaces "Sells first · N swaps" with one row per sell:
  `Sell ${fmtToken(amountIn, asset)} ${ASSET_LABEL[asset]} · at least ${fmtToken(minOut, "USDT")} USDT`
  (unknown asset → `Sell via the guard · at least … USDT`), then "You send" and "To" as today.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(dashboard): withdraw review lists each sell`.

### Task 13: Verify and hand off

- [ ] **Step 1:** `npm test`, `npm run lint`, `npm run build`: all clean; read the output.
- [ ] **Step 2:** Local production build + Playwright with mocked `/api/portfolio` (see `.playwright-mcp/mock.js`) at
  1440 and 390 px: running, renewal due, paused, stopped, stopped with leftover approvals, check late, approvals null.
  Each: no horizontal overflow, no console errors, copy as above.
- [ ] **Step 3:** Update `docs/HANDOFF.md` (what shipped, what needs a real passkey: Remove permissions, Withdraw
  review). Commit `docs(handoff): dashboard transparency phase 1`. Deploy only with the user's OK.
