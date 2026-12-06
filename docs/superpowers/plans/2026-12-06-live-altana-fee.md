# Live Altana Registration Fee Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every fixed CELO amount (19 setup, 9.5 renew, 8.5 fee, 10 kept) with values derived from Altana's live KeyStore registration fee, including the CELO reserve the agent never sells.

**Architecture:** One server read (`readRegistrationFee` in `lib/chain/reads.ts`) feeds one pure function (`celoNeeds` in `lib/rebalance/fees.ts`). APIs return the derived amounts as `celoFees`; the tick reads the fee once per run. A failed read means "all CELO is kept" everywhere, except session-key (503) and the setup gates (closed).

**Tech Stack:** Next.js 16 route handlers, viem 2, Vitest, `@altananetwork/sdk` 1.2.0 (`CELO.keyStoreController`).

**Spec:** `docs/superpowers/specs/2026-12-06-live-altana-fee-design.md` (approved 2026-12-06).

## Global Constraints

- Work on branch `feat/live-altana-fee`; one commit per task (`feat(fees): …`, `fix(dashboard): …`); never push, merge or deploy without the user's OK.
- Read-only on mainnet: no transaction, no deploy. Local runs keep `AGENT_PAUSED=true`.
- Formulas (exact): `setupFeeWei = fee × 2`; `renewWei = fee × 120 / 100`; `setupWei = fee × 240 / 100`; `keepWei = max(10 CELO, ceilToWholeCelo(renewWei × 125 / 100))`.
- Failure rule: fee unknown → `keep = all CELO held` (investable CELO 0); `POST /api/session-key` → 503 `"Altana fee unavailable, try again"`; deposit gate and `moveBlocker` closed.
- Fee read is always `readRegistrationFee().catch(() => null)` inside the caller's `Promise.all`.
- CELO shown to one decimal, rounded up, prefixed "about". UI copy in English; never promise returns.
- Static or future-dated copy uses "$0.50" wording, no CELO number: "two one-time Altana registration fees of $0.50 each, paid in CELO".

## Review Focus

- Fee read rejects inside `Promise.all` → route answers 200 with `celoFees: null`, not 500 (Task 3 test).
- Holdings poll returns `celoFees: null` → `/deposit` gate stays closed and says it is retrying (Task 5 test).
- Agent paused, or no runnable portfolio → the tick makes no fee read (Task 4 test).
- CELO price rises so the fee is small → reserve stays at the 10 CELO floor, nothing extra is sold (Task 1 test).
- Wallet holds less CELO than the reserve → investable CELO is 0, never negative (Task 2 test).

---

### Task 1: Fee read and derived amounts

**Files:**
- Modify: `lib/chain/reads.ts` (add `readRegistrationFee`)
- Create: `lib/rebalance/fees.ts`
- Modify: `lib/config.ts:26-31,41-43` (rename `CELO_KEEP` → `CELO_KEEP_FLOOR`, same value; leave `ONBOARDING_CELO`/`GRANT_FEE_CELO` for Task 2/5 to delete with their callers)
- Test: `tests/rebalance/fees.test.ts`, `tests/rebalance/config.test.ts:2,30`

**Interfaces:**
- Produces:
  - `readRegistrationFee(): Promise<bigint>` (`lib/chain/reads.ts`): `publicClient.readContract({ address: CELO.keyStoreController, abi: [getRegistrationFeeInWei() view returns (uint256)], functionName: "getRegistrationFeeInWei" })`, `CELO` from `@altananetwork/sdk`.
  - `type CeloNeeds = { feeWei: bigint; setupFeeWei: bigint; renewWei: bigint; setupWei: bigint; keepWei: bigint }`
  - `celoNeeds(feeWei: bigint | null): CeloNeeds | null`
  - `keepOf(needs: CeloNeeds | null, celoHeld: bigint): bigint`: `needs ? needs.keepWei : celoHeld`
  - `type CeloFees = Record<keyof CeloNeeds, string>`; `toCeloFees(n: CeloNeeds | null): CeloFees | null`; `fromCeloFees(f: CeloFees | null | undefined): CeloNeeds | null`
  - `celoText(wei: bigint): string`: one decimal, rounded up (`12.31` CELO → `"12.4"`)
  - `CELO_KEEP_FLOOR` (`lib/config.ts`) = `10n * 10n ** 18n`

- [ ] **Step 1: Write the failing tests** in `tests/rebalance/fees.test.ts`

```ts
const C = (n: string) => parseUnits(n, 18);
it("derives every amount from an 11 CELO fee", () =>
  expect(celoNeeds(C("11"))).toEqual({ feeWei: C("11"), setupFeeWei: C("22"), renewWei: C("13.2"), setupWei: C("26.4"), keepWei: C("17") }));
it("keeps the 10 CELO floor when the fee is small", () => expect(celoNeeds(C("5"))!.keepWei).toBe(C("10")));
it("rounds the reserve up to whole CELO", () => expect(celoNeeds(C("11.04"))!.keepWei).toBe(C("17"))); // 13.248 × 1.25 = 16.56
it("passes an unknown fee through", () => expect(celoNeeds(null)).toBeNull());
it("keeps all CELO when the fee is unknown", () => { expect(keepOf(null, C("40"))).toBe(C("40")); expect(keepOf(celoNeeds(C("11")), C("40"))).toBe(C("17")); });
it("round-trips through JSON strings", () => expect(fromCeloFees(toCeloFees(celoNeeds(C("11"))))).toEqual(celoNeeds(C("11"))));
it("shows one decimal rounded up", () => { expect(celoText(C("12.31"))).toBe("12.4"); expect(celoText(C("26.4"))).toBe("26.4"); });
```

In `tests/rebalance/config.test.ts:30`: `expect(CELO_KEEP_FLOOR).toBe(10n * 10n ** 18n)`.

- [ ] **Step 2: Run** `npx vitest run tests/rebalance/fees.test.ts tests/rebalance/config.test.ts`. Expected: FAIL (module / export missing).
- [ ] **Step 3: Implement** `lib/rebalance/fees.ts` (bigint math only; ceil to whole CELO as `((x + 10n**18n - 1n) / 10n**18n) * 10n**18n`), `readRegistrationFee` in `reads.ts`, and the rename in `lib/config.ts`; update the two existing importers of `CELO_KEEP` (`lib/rebalance/weights.ts`, `app/dashboard/summary.ts`) to the new name so nothing else changes yet.
- [ ] **Step 4: Run** the same tests, then `npm test`. Expected: PASS, no other change.
- [ ] **Step 5: Read-only mainnet check**: `node --env-file=.env.local --import tsx -e 'import("./lib/chain/reads.ts").then(async r => { const f = await import("./lib/rebalance/fees.ts"); console.log(f.celoNeeds(await r.readRegistrationFee())); })'`. Expected: `feeWei` ≈ 11e18, `keepWei` 17e18 (fee ~11.0–11.2 today).
- [ ] **Step 6: Commit** `feat(fees): read Altana's registration fee and derive CELO needs`.

### Task 2: Reserve-aware money math

**Files:**
- Modify: `lib/rebalance/weights.ts:7-12`, `lib/rebalance/preview.ts:12-16`, `lib/altana/client.ts:18-33`, `lib/config.ts` (delete `GRANT_FEE_CELO`)
- Test: `tests/rebalance/weights.test.ts:8-20`, `tests/rebalance/plan.test.ts:224-251`, `tests/rebalance/preview.test.ts:54-58`, `tests/altana/client.test.ts:28-56`

**Interfaces:**
- Consumes: `CeloNeeds`, `CELO_KEEP_FLOOR` (Task 1).
- Produces:
  - `investable(h: Holdings, keepWei: bigint): Holdings` (required argument; CELO above `keepWei`, floored at 0)
  - `afterSetup(h: Holdings, setupFeeWei: bigint, keepWei: bigint): Holdings` (subtracts the two registrations, then `investable`)
  - `capsFor(holdings: Holdings, prices: Prices, celoFeeCapRaw: bigint, keepWei: bigint): SpendCap[]`

Callers in `app/` and `lib/agent/tick.ts` stop type-checking until Tasks 3–6 pass the new argument; Vitest is this task's gate, `npm run build` is Task 7's.

- [ ] **Step 1: Update the tests first.**
  - weights: `investable({ CELO: 141e18 }, 10e18).CELO === 131e18`; `investable({ CELO: 9e18 }, 10e18).CELO === 0n`; new: `investable({ CELO: 20e18 }, 17e18).CELO === 3e18`.
  - plan: pass `CELO_KEEP_FLOOR` where `investable(raw)` is called (values unchanged).
  - preview: `afterSetup({ USDT, CELO: 40e18 }, 22e18, 10e18).CELO === 8e18`; `afterSetup({ USDT, CELO: 20e18 }, 22e18, 10e18).CELO === 0n`.
  - client: existing `capsFor(..., CELO_FEE_RESERVE)` calls gain `CELO_KEEP_FLOOR` (values unchanged); new: with `keepWei = 17e18` and `CELO: 20e18` the CELO cap is `3e18 + CELO_FEE_RESERVE`.
- [ ] **Step 2: Run** `npx vitest run tests/rebalance tests/altana/client.test.ts`. Expected: FAIL (old signatures).
- [ ] **Step 3: Implement** the three signatures; delete `GRANT_FEE_CELO`. Update the `afterSetup` doc comment (two registrations, reserve passed in).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fees): pass the CELO reserve into investable, afterSetup and capsFor`.

### Task 3: API routes return `celoFees` and apply the failure rule

**Files:**
- Modify: `app/api/holdings/route.ts`, `app/api/portfolio/route.ts:24-60`, `app/api/withdraw-plan/route.ts:13-30` (and its doc comment at `:48`), `app/api/session-key/route.ts:53-65`
- Test: `tests/api/portfolio.test.ts` (also covers the holdings route), `tests/api/withdraw-plan.test.ts`, `tests/api/session-key.test.ts`

**Interfaces:**
- Consumes: `readRegistrationFee`, `celoNeeds`, `keepOf`, `toCeloFees` (Task 1); `investable`, `capsFor` (Task 2).
- Produces: `GET /api/holdings` and `GET /api/portfolio` JSON gain `celoFees: CeloFees | null`.

- [ ] **Step 1: Write the failing tests.** In each of the three test files add `readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n)` to the existing `vi.mock("@/lib/chain/reads", …)` (fee 5 → reserve 10, so existing expectations hold). New cases:
  - portfolio: `celoFees` equals `toCeloFees(celoNeeds(5e18))`; with `readRegistrationFee` rejecting once → status 200, `celoFees: null`, `totalUsd` excludes all CELO.
  - holdings route (same file): same two cases.
  - withdraw-plan: fee rejecting → plan sells no CELO (no sell path from CELO in the response).
  - session-key: fee rejecting → 503 `{ error: "Altana fee unavailable, try again" }` and no session row.
- [ ] **Step 2: Run** `npx vitest run tests/api`. Expected: new cases FAIL.
- [ ] **Step 3: Implement**: each route adds `readRegistrationFee().catch(() => null)` to its existing `Promise.all`, computes `needs = celoNeeds(fee)` and `keep = keepOf(needs, holdings.CELO ?? 0n)`, passes `keep` to `investable` / `capsFor`. Holdings and portfolio add `celoFees: toCeloFees(needs)`. Session-key returns the 503 when `needs` is null, before `capsFor`.
- [ ] **Step 4: Run** `npx vitest run tests/api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fees): live CELO reserve and fee in the API routes`.

### Task 4: Tick reads the fee once

**Files:**
- Modify: `lib/agent/tick.ts:15-19,57-81,190-207`, `app/api/tick/route.ts:5,38`
- Test: `tests/agent/tick.test.ts`

**Interfaces:**
- Consumes: `readRegistrationFee`, `celoNeeds`, `keepOf` (Task 1); `investable` (Task 2).
- Produces: `TickDeps.reads.readRegistrationFee: typeof readRegistrationFee`; `runOne(d, r, now, needs: CeloNeeds | null)`.

- [ ] **Step 1: Write the failing tests.** Add `readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n)` to `deps().reads`. New cases:
  - `env.paused` → `readRegistrationFee` not called.
  - `rows: []` → `readRegistrationFee` not called.
  - two rows → called once.
  - fee rejecting → portfolios still trade their non-CELO assets, no order sells CELO, `scheduleRetry` and `alert` not called.
  - fee 11 CELO with holdings CELO 20 → CELO sold is at most 3 CELO (reserve 17).
- [ ] **Step 2: Run** `npx vitest run tests/agent/tick.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement**: in `runTick`, after `getRunnablePortfolios`, `const needs = rows.length ? celoNeeds(await d.reads.readRegistrationFee().catch(() => null)) : null;` and pass it to `runOne`; in `runOne`, `investable(held, keepOf(needs, held.CELO ?? 0n))`, keeping the existing `celoSellable` clamp. Wire `readRegistrationFee` into `metrics.timedMethods("rpc", …)` in `app/api/tick/route.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/agent tests/api/tick.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agent): keep the live CELO reserve in the tick`.

### Task 5: Onboarding pages

**Files:**
- Modify: `app/_components/data.ts:7,37`, `app/deposit/page.tsx:47,53`, `app/approve/page.tsx:101,112`, `app/plan/preview.tsx:26,47`, `app/_components/shell.tsx:6,49`, `app/page.tsx:5,20-21,25,37,54`, `app/_landing/how-it-works.tsx:5,15`, `lib/config.ts` (delete `ONBOARDING_CELO` and its comment)
- Test: `tests/app/deposit-gate.test.ts`

**Interfaces:**
- Consumes: `CeloFees`, `fromCeloFees`, `celoText` (Task 1); `afterSetup` (Task 2); `celoFees` in the holdings response (Task 3).
- Produces: `HoldingsResponse.celoFees?: CeloFees | null`; `depositOk(h)` unchanged signature, CELO check `raw(h, "CELO") >= needs.setupWei`, `false` when `celoFees` is null/missing.

- [ ] **Step 1: Update `tests/app/deposit-gate.test.ts`**: `h()` gains `celoFees: toCeloFees(celoNeeds(11e18))`. Cases: 26 CELO → `celo: false`; 27 CELO → `celo: true`; `celoFees: null` with 141 CELO → `celo: false`; `null` response → both false (existing).
- [ ] **Step 2: Run** `npx vitest run tests/app/deposit-gate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `depositOk`, then the copy:
  - `/deposit:47`: "Add at least about {setupWei} CELO. Setup pays about {setupFeeWei} CELO in two one-time Altana registration fees ($0.50 each). Before access ends, the dashboard tells you how much CELO a renewal needs." `:53` row label `CELO ≥ {setupWei}`; with `celoFees` null the row reads "Couldn't read Altana's fee, retrying…".
  - `/approve:101`: "Sell CELO above the {keepWei} CELO it keeps for renewal fees. It never buys CELO." `:112`: "…Setup pays Altana about {setupFeeWei} CELO." (null: "Altana's two $0.50 registration fees, paid in CELO").
  - `/plan` preview: `afterSetup(h, needs.setupFeeWei, needs.keepWei)`; `:47` "{keepWei} CELO stays aside for renewal fees and is not invested." With `celoFees` null, render nothing for the preview (the gate upstream is closed anyway).
  - `shell.tsx:49`, `app/page.tsx` (`:25`, `:37`, `:54`; delete `celo`/`celoUsd`), `how-it-works.tsx:15` chip "CELO for fees": the $0.50 wording from Global Constraints.
- [ ] **Step 4: Run** `npx vitest run tests/app` and `npm run lint`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit** `feat(onboarding): show the live Altana fee and setup CELO`.

### Task 6: Dashboard and renewal reminder

**Files:**
- Modify: `app/dashboard/summary.ts:2,10-30,40-41,141,166-182`, `app/dashboard/page.tsx:120,203`, `app/dashboard/actions.tsx:232,235,238,348,381,384,390`, `app/dashboard/mix-preview.tsx:15`, `lib/notify/calendar.ts:22`
- Test: `tests/app/dashboard-summary.test.ts:111-146`, `tests/notify/calendar.test.ts`

**Interfaces:**
- Consumes: `CeloFees`, `fromCeloFees`, `celoText`, `keepOf` (Task 1); `investable` (Task 2); `celoFees` in the portfolio response (Task 3).
- Produces: `Portfolio.celoFees: CeloFees | null`; `moveBlocker(celoRaw: bigint, needs: CeloNeeds | null): string | null`; `accessNotice(d, now)` unchanged signature, reads `d.celoFees`.

- [ ] **Step 1: Update the tests** (fixture `celoFees: toCeloFees(celoNeeds(11e18))`):
  - `accessNotice` late: matches `/Renewing costs about 11\.0 CELO in fees, so keep about 13\.2 CELO in your wallet \(you have 141\.5 CELO\)\.$/`; with 3 CELO: ends `Deposit about 10.2 CELO first.`; with `celoFees: null`: `/Renewing pays Altana's \$0\.50 registration fee in CELO \(you have 141\.5 CELO\)\.$/`.
  - `moveBlocker(celo(27), needs)` → null; `moveBlocker(celo(12), needs)` → `"Moving runs the setup again, which needs about 26.4 CELO in your wallet (about 22.0 CELO pays Altana's two registration fees; the rest stays). Deposit about 14.4 CELO first."`; `moveBlocker(celo(141), null)` → `"Couldn't read Altana's fee. Try again in a moment."`.
  - Activity line (`:128`): `"Bitcoin was under its target. Sold CELO above the amount kept for renewal fees."`.
  - calendar: description contains `"keep enough CELO for Altana's $0.50 registration fee; the dashboard shows the amount"` and no `9.5`.
- [ ] **Step 2: Run** `npx vitest run tests/app/dashboard-summary.test.ts tests/notify/calendar.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the summary functions and calendar text, then the UI: `page.tsx:120` splits kept / sellable CELO with `keepOf(needs, celoHeld)` (null: all kept); `page.tsx:203` footnote "Each access grant also paid Altana's $0.50 registration fee in CELO, not included here."; `actions.tsx` notes use `celoText(needs.feeWei)` / `renewWei` / `setupWei` with the $0.50 wording when `needs` is null; `mix-preview` uses `investable(h, keepOf(needs, h.CELO ?? 0n))`; pass `needs` to `moveBlocker` at its call site.
- [ ] **Step 4: Run** `npm test` and `npm run lint`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit** `feat(dashboard): live renewal and reserve amounts`.

### Task 7: Whole-branch verification and handoff

**Files:**
- Modify: `docs/HANDOFF.md` (new section: live Altana fee, branch state, local test steps from spec §6)

- [ ] **Step 1: Leftover scan**: `grep -rnE "8\.5 CELO|9\.5|19 CELO|ONBOARDING_CELO|GRANT_FEE_CELO|RENEW_CELO|CELO_KEEP\b|10 CELO" app lib`. Expected: only `CELO_KEEP_FLOOR` and its doc comment.
- [ ] **Step 2: Gates**: `npm test`, `npm run lint`, `npm run build`. Expected: all pass, 0 lint errors, build succeeds.
- [ ] **Step 3: Repeat the Task 1 Step 5 mainnet read.** Expected: same shape, fee ≈ 11 CELO.
- [ ] **Step 4: Local smoke** (`AGENT_PAUSED=true npm run dev`): `/deposit` for a wallet with 19.5 CELO shows ≈ 26.5 and WAITING; landing shows the $0.50 wording.
- [ ] **Step 5: Commit** `docs(handoff): live Altana fee branch ready for local test`. Stop: the user tests locally, then decides on merge and deploy.
