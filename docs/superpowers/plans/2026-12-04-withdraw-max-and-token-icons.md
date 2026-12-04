# Withdraw maximum and token icons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The withdraw form shows today's maximum (with Max and the reasons the rest waits) and never builds a batch the guard rejects; token logos appear next to token names.

**Architecture:** `planWithdrawToUsdt` becomes the single source of truth: it takes per-asset live quotes plus the guard's remaining allowance and swaps, plans around every guard rule, and returns `maxUsd` and `waiting`. `GET /api/withdraw-plan` exposes the maximum; `POST` builds calls straight from the plan. The form fetches the maximum when it opens. Icons are one `TokenIcon` component over local SVGs.

**Tech Stack:** Next.js 16 route handlers, React 19 client components, viem, Vitest, Playwright (mocked API) for UI checks.

**Specs:** `docs/superpowers/specs/2026-12-04-withdraw-max-design.md`, `docs/superpowers/specs/2026-12-04-token-icons-design.md` (both approved 2026-12-04).

## Global Constraints

- No guard change (immutable). No new dependency.
- UI copy in English, exactly as given in the tasks. Never promise returns; XAUt0 copy keeps "tracks the world gold price, not physical gold" where it already appears.
- Guard minimum per sale: `GUARD_MIN_NOTIONAL_USDT = 1_000_000n` (1 USDT, `GuardV2Config.sol:26`); the guard counts a sell's notional as its USDT output.
- Slippage and allowance headroom both use `RULES.slippageBps` (100 = 1%).
- Never broadcast a mainnet transaction, deploy or push without the user's explicit OK for that exact action.
- Before writing Next.js code, read `node_modules/next/dist/docs/01-app/` pages for route handlers (GET/POST in `route.ts`).
- One commit per task, `feat(withdraw): …` / `fix(dashboard): …` / `feat(ui): …`, ending with the `Co-Authored-By` line.
- Done means `npm test`, `npm run lint`, `npm run build` all pass, read from their output.

## Review Focus

1. **The user types the max exactly as shown.** `usd()` rounds to cents, so $30.8150 would show "$30.82", which the server would refuse. The headline and the "Withdraw $X instead" amount use the max floored to cents. Test: `floorCents` in Task 3.
2. **The agent trades between the user's GET and Confirm.** Its trade uses up allowance, so the POST recomputes and answers `over_max` with a new max. The 1% headroom absorbs output above the quote. Test: Task 1 "Σ quote never exceeds remaining × 0.99", Task 2 "over_max".
3. **A wallet with only USDT, or with no guard limits set** (`limitsSet` false). The max equals the USDT held, and GET must not fail. Test: Task 2 "USDT-only wallet with no limits".
4. **The price oracle is down when the form opens.** GET returns 503, and the form falls back to today's behaviour without a headline. Tests: Task 2 "GET 503" and Task 3 (Playwright fallback case).
5. **A request needs only a few cents of sales.** For example, a $0.45 shortfall would fall under the guard's $1 minimum. The sell is raised to clear the minimum, and the extra stays in the wallet as USDT. Test: Task 1 "raises a small sell to the guard minimum".

---

### Task 1: Planner plans around the guard

**Files:**
- Modify: `lib/config.ts` (add `GUARD_MIN_NOTIONAL_USDT`)
- Modify: `lib/rebalance/plan.ts:103-131` (`planWithdrawToUsdt`)
- Test: `tests/rebalance/plan.test.ts` (rewrite the `planWithdrawToUsdt` block and the "withdraw never sells into the reserve" case to the new signature)

**Interfaces:**
- Produces (exported from `lib/rebalance/plan.ts`):
  ```ts
  export type WithdrawSell = Order & { minOut: bigint };
  export type WaitingReason = "price_gap" | "below_guard_min" | "daily_limit" | "no_swaps";
  export type Waiting = { asset?: Exclude<AssetId, "USDT">; usd: number; reason: WaitingReason };
  export type Sellable = Partial<Record<Exclude<AssetId, "USDT">, { amountIn: bigint; quote: bigint } | "price_gap">>;
  export function planWithdrawToUsdt(i: {
    holdings: Holdings; prices: Prices; targets: Targets; usd: number | "max";
    sellable: Sellable; remainingNotionalUsd: number; swapsLeft: number;
  }): { sells: WithdrawSell[]; transferUsdtRaw: bigint; maxUsd: number; waiting: Waiting[] };
  ```

Algorithm (not determined by the signature): walk the held risk assets most-overweight-first (keep today's `over` sort).
- **`price_gap`:** an asset marked `price_gap` is skipped and its whole TWAP value goes to `waiting`. If `sellable.amountIn < held`, the unsold rest also goes to `waiting` as `price_gap`.
- **Budget:** quotes are counted against `capRaw = remainingNotionalUsd × (1 − slippageBps/1e4)` in USDT raw, and a sell of `amount` gets a proportional quote `quote × amount / amountIn`, with `minOut = quoteFor(amount) × (10000 − slippageBps) / 10000`.
- **How much to take:** take `min(quote, capLeft, neededQuote)`, where `neededQuote = needRaw × 10000 / (10000 − slippageBps)`; for `"max"`, `needRaw` is unbounded.
- **Guard minimum:** if the take's `minOut` is under `GUARD_MIN_NOTIONAL_USDT`:
  - Raise it to the smallest take that clears the minimum, when the quote and `capLeft` allow.
  - Otherwise drop the sell and send its value to `waiting`: `below_guard_min` when the whole holding is too small, `daily_limit` when the cap cut it.
- **Unsold value:** what the cap leaves unsold goes to `waiting` as `daily_limit`. Once `swapsLeft` sells are used, every further asset goes to `waiting` as `no_swaps`.
- **`maxUsd`** = (USDT held + Σ minOut of the `"max"` walk) / 1e6, computed on every call. `waiting` always comes from the `"max"` walk.
- **`transferUsdtRaw`:** for `"max"`, USDT held + Σ minOut. For a number, `min(requestedRaw, USDT held + Σ minOut)`.

- [ ] **Step 1: Write the failing tests**

Fixture: a helper `atQuote(h, p)` builds `Sellable` with `quote` = TWAP value in USDT raw for every held risk asset. The measured wallet below comes from the spec.

```ts
const wallet = { USDT: 17_304958n, XAUT0: 2163n, WBTC: 12968n, WETH: 3514556732750712n, CELO: 4543655491126390229n };
const wPrices = { USDT: 1, XAUT0: 3718.5495, WBTC: 52926.35, WETH: 1603.4834, CELO: 0.0553238 };
const wSell: Sellable = { XAUT0: { amountIn: 2163n, quote: 8_011000n }, WETH: { amountIn: 3514556732750712n, quote: 5_633000n },
  WBTC: "price_gap", CELO: { amountIn: 4543655491126390229n, quote: 251000n } };
const wBase = { holdings: wallet, prices: wPrices, targets: PRESETS.balanced, sellable: wSell, remainingNotionalUsd: 20.467268, swapsLeft: 24 };
```

- `it("measured wallet: max $30.81, WBTC and CELO wait")`:
  - `maxUsd` toBeCloseTo(30.8125, 3); the `"max"` plan sells exactly `["WETH","XAUT0"]` in any order.
  - `waiting` contains `{asset:"WBTC", reason:"price_gap"}` with usd ≈ 6.86 and `{asset:"CELO", reason:"below_guard_min"}` with usd ≈ 0.25.
- `it("every sell clears the guard minimum")`: for `usd` in `[18, 20, 25, "max"]` on `wBase`, every `minOut >= GUARD_MIN_NOTIONAL_USDT`.
- `it("raises a small sell to the guard minimum")`: `usd: 18` on `wBase` → exactly one sell, `minOut >= 1_000_000n`, and `transferUsdtRaw` is `18_000000n`.
- `it("no limits in the way: max is everything sellable")`:
  - On `drifted` with `atQuote`, remaining 1000, swaps 24: `maxUsd` toBeCloseTo(20 + 80 × 0.99, 6).
  - `"max"` sells all of XAUT0 and CELO, and `waiting` is `[]`.
- `it("cuts the last sell at the allowance, Σ quote never exceeds remaining × 0.99")`:
  - On `drifted`, remaining 30: Σ proportional quotes ≤ 29.7 USDT raw.
  - `waiting` has a `daily_limit` entry for the cut remainder.
- `it("one swap left: the rest waits as no_swaps")`: `swapsLeft: 1` → one sell, the other asset is in `waiting` as `no_swaps`.
- `it("USDT covers it: no sells")`: `usd: 10` on `drifted` → `sells` `[]` and `transferUsdtRaw` `10_000000n`.
- Rewrite "withdraw never sells into the reserve" with `sellable: atQuote(investable(raw), prices)`, remaining 1000, swaps 24, `usd: "max"`. Same assertion as today.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/rebalance/plan.test.ts`
Expected: FAIL (type and assertion errors on `sellable`, `maxUsd`, `waiting`).

- [ ] **Step 3: Add `export const GUARD_MIN_NOTIONAL_USDT = 1_000_000n;` to `lib/config.ts` with a one-line why-comment, then implement `planWithdrawToUsdt` as above**

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/rebalance/plan.test.ts`
Expected: PASS. `npx tsc --noEmit` shows the route as the only remaining caller to fix (Task 2).

- [ ] **Step 5: Commit** `feat(withdraw): plan around guard minimum, allowance, swaps and price gaps`

### Task 2: Withdraw API returns the maximum

**Files:**
- Modify: `lib/agent/size.ts` (add `sellQuotes`)
- Modify: `app/api/withdraw-plan/route.ts`
- Test: `tests/api/withdraw-plan.test.ts`

**Interfaces:**
- Consumes: `planWithdrawToUsdt`, `Sellable`, `Waiting` (Task 1).
- Produces:
  - `export async function sellQuotes(holdings: Holdings, prices: Prices, size: typeof sizeByImpact): Promise<Sellable>` in `lib/agent/size.ts`.
    - Covers every risk asset with a held amount > 0.
    - Calls `size(sellPath, held, twapOut(asset, "sell", price))`.
    - Returns `withinLimit && quote > 0n ? { amountIn, quote } : "price_gap"`.
  - `GET /api/withdraw-plan` → `200 { maxUsd: number, totalUsd: number, waiting: Waiting[] }`, `401`, `404 no portfolio`, `503 price oracle unavailable`.
    - No `resetsAt`: the form already has `resetText(now)`.
  - `POST /api/withdraw-plan` body `{ usd: number } | { max: true }`:
    - Valid request: response unchanged (`guard, usdt, transferUsdtRaw, sells[{path, amountIn, minOut, deadline}]`).
    - `409 { error: "over_max", maxUsd, waiting }` when `usd > maxUsd`.
    - `400 nothing to withdraw` when the transfer is 0.
    - `daily_limit` and `too_large` errors are removed.

Route shape: one `load(wallet)` helper both handlers share. It reads holdings, prices and limits as today, then `sellQuotes`, and passes `remainingNotionalUsd: limits.limitsSet ? limits.remainingNotionalUsd : 0` to the planner. POST builds calls from `plan.sells` directly (`encodePath` of `ROUTES[asset].sell`, the plan's `amountIn`/`minOut`, deadline now + 600 s). It does not run a second `sizeOrder`.

- [ ] **Step 1: Write the failing tests** (keep the existing mocks; the `sizeByImpact` mock already quotes at TWAP)

- `it("GET 401 without auth, 200 with maxUsd, totalUsd, waiting")`: the existing fixture is USDT 40, XAUT0 $30 and 51 investable CELO ($25.50), with $50 remaining. The cap of 49.5 cuts the sells, so `maxUsd` toBeCloseTo(40 + 49.5 × 0.99, 2) (= 89.005), and `waiting` holds one `daily_limit` entry.
- `it("GET 503 when the oracle is down")`: `readTwapPrices` rejects once with `new OracleUnavailableError(...)`.
- `it("USDT-only wallet with no limits")`:
  - Holdings `{ USDT: 40_000000n }` and limits `limitsSet: false`, all zeros.
  - GET `maxUsd` 40. POST `{ max: true }` → `sells` `[]` and `transferUsdtRaw` `"40000000"`.
- `it("POST { max: true } transfers maxUsd")`: `BigInt(transferUsdtRaw)` equals `Math.round(maxUsd × 1e6)` ± 1.
- `it("POST over the maximum → 409 over_max with the new max")`: limits remaining 5 → POST `usd: 70` → 409, `error` `"over_max"`, `maxUsd` < 70.
- `it("an asset over the impact limit is left out and waits")`:
  - Mock `sizeByImpact` so the XAUT0 path (`pathAsset(path) === "XAUT0"`) returns `withinLimit: false`.
  - GET `waiting` has `{ asset: "XAUT0", reason: "price_gap" }`; POST `{ max: true }` has no XAUT0 sell.
- `it("never returns a sell under the guard minimum")`: every `BigInt(minOut) >= 1_000_000n` for POST `usd` 41, 45 and `{ max: true }`.
- Delete the old `too_large` and `daily_limit` cases. Their behaviour is now covered by `price_gap` / `over_max`.

- [ ] **Step 2: Run to verify they fail** — `npx vitest run tests/api/withdraw-plan.test.ts`. Expected: FAIL (no GET export, no `maxUsd`).
- [ ] **Step 3: Implement `sellQuotes` and the route as specified**
- [ ] **Step 4: Run to verify they pass** — `npx vitest run tests/api/withdraw-plan.test.ts tests/rebalance/plan.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(withdraw): GET today's maximum, POST plans within it`

### Task 3: Withdraw form shows the maximum

**Files:**
- Modify: `app/dashboard/summary.ts` (add `waitingLine`, `floorCents`)
- Modify: `app/dashboard/actions.tsx` (withdraw `<details>`, send `<details>` ref)
- Test: `tests/app/dashboard-summary.test.ts`

**Interfaces:**
- Consumes: `GET`/`POST /api/withdraw-plan` (Task 2), `Waiting` type (Task 1).
- Produces:
  - `export const floorCents = (n: number) => Math.floor(n * 100 + 1e-9) / 100;`
  - `export function waitingLine(w: Waiting, now: number): string`

Exact copy (spec §3), where `L` = `ASSET_LABEL[asset]`, `$v` = `usd(w.usd)` and `T` = `TICKER[asset] ?? ASSET_LABEL[asset]`:
- price_gap: `` `${L} (${$v}) can't be sold right now: its pool price is more than 0.5% below the market price. Try again later, or send it as ${T}.` ``
- below_guard_min: `` `${L} (${$v}) is under the guard's $1 minimum per sale.` ``
- daily_limit: `` `${$v} is over today's trade allowance. It resets ${resetText(now)}.` ``
- no_swaps: `` `No swaps left today. They reset ${resetText(now)}.` ``

Form behaviour (`actions.tsx`):
- **On open:** the withdraw `<details onToggle>` (when it opens) and every successful withdrawal fetch `GET /api/withdraw-plan`. A new state holds `{ maxUsd, totalUsd, waiting } | "loading" | null`; `null` means the read failed.
- **Loading:** `<div className="loader" />` plus "Checking what you can withdraw today…".
- **Headline:**
  - `` `You can withdraw up to ${usd(floorCents(maxUsd))} today` `` with a `Max` ghost compact button.
  - Max sets the amount field to `floorCents(maxUsd)` and a `max` flag. Review then sends `{ max: true }`; typing in the field clears the flag.
- **When `maxUsd < totalUsd`:**
  - One muted `fine` line per `waiting` entry (`waitingLine`).
  - On a `price_gap` line, the text "send it as …" is a link button. It sets `sendAsset` to that asset, opens the "Send a token" `<details>` (via a ref, `.open = true`) and focuses its select.
- **Always:** "Up to 1% of what is sold is kept back as price protection and stays in your wallet as USDT."
- **Amount over the max:**
  - Below the field: `<span id="amt-err" className="fine" style={{ color: "var(--danger)" }}>More than you can withdraw today.</span>`.
  - Then a link button `` `Withdraw ${usd(floorCents(maxUsd))} instead` ``, which acts like Max. Review is disabled, and the field has `aria-invalid` / `aria-describedby`.
- **`409 over_max`:**
  - Replace the max and waiting state from the response. Show `` `Prices moved since you opened this. You can now withdraw up to ${usd(floorCents(maxUsd))}.` `` in the form's status line, and keep the amount.
  - Remove the `daily_limit` / `too_large` entries from `WITHDRAW_ERRORS`.
- **`maxUsd === 0`:** the headline reads "Nothing can be withdrawn as USDT right now", the reasons show, the amount, Review and Max are hidden, and the Send a token link shows.
- **GET failed (`null`):** no headline. The form works as today.

- [ ] **Step 1: Write the failing tests** in `tests/app/dashboard-summary.test.ts`:
  - `floorCents(30.8199)` → `30.81`; `floorCents(30.81)` → `30.81`; `floorCents(0)` → `0`.
  - One `waitingLine` case per reason, with the exact strings above. Use `now = Date.parse("2026-12-04T18:48:00Z")`, so `resetText` gives `"in 5 h 12 min (00:00 UTC)"`. Use WBTC $6.86 for `price_gap` (ends "send it as WBTC.") and CELO $0.25 for `below_guard_min`.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run tests/app/dashboard-summary.test.ts`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement `floorCents`, `waitingLine`, then the form behaviour above**
- [ ] **Step 4: Run** — `npx vitest run tests/app/dashboard-summary.test.ts`. Expected: PASS.
- [ ] **Step 5: Check the UI** on `npm run build && npm start` with Playwright, mocking `/api/portfolio` and `/api/withdraw-plan` (`page.route`), at 1440 and 390 px. Check these cases:
  - loading
  - max = total
  - the measured-wallet response (headline "$30.81", WBTC and CELO lines)
  - over-max inline fix
  - 409 refresh
  - GET 500 fallback
  - max 0
  - "send it as WBTC" opens Send a token with WBTC selected

  Expected: copy as above, no horizontal overflow, no console errors.
- [ ] **Step 6: Commit** `feat(withdraw): show today's maximum, Max and why the rest waits`

### Task 4: Mix chip stops promising trades under the floor

**Files:**
- Modify: `app/dashboard/page.tsx` (drift chip in the mix card, ~line 150)

- [ ] **Step 1: Gate the "… over · sells next" / "… under · buys next" chip on `!belowFloor`.** The condition becomes `running && !belowFloor && Math.abs(w - t) > bandBps(t)`. Do it in both places it appears: the className and the text. Otherwise the chip falls back to `driftText`.
- [ ] **Step 2: Check** with Playwright, mocking a running portfolio at $0.30 total with USDT 100%. The chips show `driftText`, never "next", and the status card says "Waiting for funds".
- [ ] **Step 3: Commit** `fix(dashboard): no "sells/buys next" while the portfolio is under the floor`

### Task 5: Token icons

**Precondition:** the user adds `public/tokens/{usdt,xaut0,wbtc,weth,celo}.svg` and `public/tokens/SOURCES.md` (source URL and usage terms per logo; user decision 2026-12-04). Do not start this task until those files exist.

**Files:**
- Create: `app/_components/token-icon.tsx`
- Modify: `app/globals.css` (`.token-icon`)
- Modify: `app/dashboard/page.tsx` (lines 142, 178, 204)
- Modify: `app/dashboard/actions.tsx` (withdraw review sells, waiting lines, send select)
- Modify: `app/plan/page.tsx:59`, `app/plan/preview.tsx` (order lines only), `app/page.tsx:127`
- Test: `tests/app/token-icons.test.ts`

**Interfaces:**
- Produces: `export function TokenIcon({ asset, size = 16 }: { asset: AssetId; size?: number })`.
  - Renders `<img src={`/tokens/${asset.toLowerCase()}.svg`} alt="" width={size} height={size} className="token-icon" />`.
  - Add an eslint-disable comment for `@next/next/no-img-element` with its why: a 16 px local SVG gains nothing from the optimiser.

- [ ] **Step 1: Read each SVG.**
  - `grep -iE "<script|href=\"http|xlink:href=\"http|@import|<foreignObject" public/tokens/*.svg` must print nothing. Report any match to the user instead of committing.
  - Read `SOURCES.md` and confirm it has one entry per file.
- [ ] **Step 2: Write the failing test** `it("every asset has an icon file")`. For each `AssetId` (`[...ASSETS, "CELO"]`), `existsSync(\`public/tokens/${a.toLowerCase()}.svg\`)` is true.
- [ ] **Step 3: Run** — `npx vitest run tests/app/token-icons.test.ts`. Expected: PASS when the user's files are in place, FAIL naming the missing one otherwise.
- [ ] **Step 4: Add `TokenIcon`, `.token-icon { flex: none; border-radius: 50%; vertical-align: -3px; }`, and place it per the spec table:**
  - The mix row icon replaces `.swatch`; bars and legends in charts keep their colours.
  - Send a token: show the icon of `sendAsset` beside the `<select>`.
- [ ] **Step 5: Check** with Playwright on a production build, 1440/390 px, light and dark. Every table place shows its icon, no `/tokens/` 404 in the network log, and no overflow. If a logo vanishes in dark mode, add `box-shadow: 0 0 0 1px var(--line)` to `.token-icon` only.
- [ ] **Step 6: Commit** `feat(ui): token icons` (include the user's SVGs and `SOURCES.md`).

### Task 6: Verify and hand off

- [ ] **Step 1:** `npm test`, `npm run lint` and `npm run build`. Read the output: all pass.
- [ ] **Step 2: Mainnet, read-only.**
  - Run a throwaway script under `scripts/` (deleted after, as on 2026-12-04) with `GUARD_ADDRESS=0xa01083B339638006178696C7318ef9E540E2b5D1`.
  - It calls the new `sellQuotes` + `planWithdrawToUsdt({ usd: "max" })` for wallet `0x45a0b495e0b8904C54caB9Ea4bfad551513eA686`, and prints `maxUsd`, `waiting` and each sell's `minOut`.
  - Expected: every `minOut ≥ 1_000_000n`, and Σ quote ≤ remaining allowance × 0.99. Prices move, so the max will differ from $30.81.
- [ ] **Step 3:** Update `docs/HANDOFF.md`: what shipped, the checks above, and what was not exercised with a real passkey (a real withdrawal).
  - Refresh the README screenshots that show changed screens (landing table, `/plan`).
  - Commit `docs(handoff): withdraw maximum and token icons`.
- [ ] **Step 4:** Ask the user for OK before any production deploy and before a real mainnet withdrawal test.
