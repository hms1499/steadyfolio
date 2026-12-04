# Withdraw: show today's maximum up front (design)

**Intent.** "Withdraw as USDT" asks for an amount, and the user learns that it can't be done only after Review
(`daily_limit`, `too_large`) or, worse, after the passkey, when the guard reverts the batch. The form should say, as
soon as it opens, how much can be withdrawn today, why the rest has to wait, and offer a one-tap Max. The number
shown must be the number the confirm step accepts and the guard executes.

## Measured on a real wallet (2026-12-04 02:23 UTC, Celo mainnet, read-only)

Wallet `0x45a0b495e0b8904C54caB9Ea4bfad551513eA686`, guard v2, Balanced mix:

| | Held | Value (TWAP) | Live sell quote vs TWAP |
|---|---|---|---|
| USDT | 17.304958 | $17.30 | n/a |
| XAUt0 | 0.002163 | $8.04 | −39 bps (fee 0.3% + spot gap), OK |
| WBTC | 0.00012968 | $6.86 | **−72 bps at every size**: above the 50 bps limit, halving doesn't help |
| WETH | 0.003514… | $5.64 | −2 bps, OK |
| CELO above the 10 kept | 4.54 | $0.25 | n/a |

Investable total $38.10. Guard `limitsOf`: $20.47 daily notional (50% of the value at grant), nothing used, 24 swaps.

Simulating the current `/api/withdraw-plan` against live quotes:
- Up to **$17.30** (the USDT on hand) works: no sells.
- **Any amount above $17.30 fails on-chain.** On Balanced the planner sells the most overweight first, which is the
  $0.25 of CELO (target 0). The guard counts a sell's notional as its USDT output and reverts under
  `minNotional` = 1 USDT (`RebalanceGuard.sol:149`, `GuardV2Config.sol:26`). The API doesn't check this, so Review
  passes and the atomic batch reverts after the passkey. A small top-up (e.g. $18 → a $0.45 WETH sell) hits the same.
- From about $23, the next sell is WBTC: Review returns `too_large` ("Try a smaller amount"), which is misleading:
  WBTC's gap does not shrink with size.
- Withdraw all also needs $20.76 of sells, over the $20.47 allowance (`daily_limit`).

With the design below, the same wallet would show **"You can withdraw up to $30.81 today"**: $17.30 USDT +
(WETH $5.63 + XAUt0 $8.01 quotes) × 0.99 slippage protection. WBTC ($6.86) and the CELO ($0.25) are listed as
waiting, with the reason.

## Goals
1. The withdraw form shows today's maximum when it opens, with a Max button.
2. When the maximum is below the total, one line per reason says what waits and until when.
3. Review never accepts an amount the guard will reject; the passkey prompt is never wasted on a reverting batch.
4. Typing more than the maximum is caught inline, with a one-tap fix.

**Non-goals.** No guard change (immutable). No multi-day or scheduled withdrawal. No new dependency. Withdraw stays
USDT-only; "Send a token" remains the way to move an unsellable asset as is.

## Design

### 1. Planner: plan around the limits instead of failing on them (`lib/rebalance/plan.ts`)

`planWithdrawToUsdt` gets what the route already reads, and returns the best feasible plan plus what has to wait:

```ts
planWithdrawToUsdt(i: {
  holdings: Holdings; prices: Prices; targets: Targets;
  usd: number | "max";
  sellable: Partial<Record<Risk, { amountIn: bigint; quote: bigint } | "price_gap">>; // from sizeByImpact, per asset
  remainingNotionalUsd: number; swapsLeft: number;
}): { sells: Order[]; transferUsdtRaw: bigint; maxUsd: number; waiting: { asset?: Risk; usd: number; reason: Waiting }[] }
type Waiting = "price_gap" | "below_guard_min" | "daily_limit" | "no_swaps";
```

Rules, in order, most overweight first (as today):
- An asset marked `price_gap` (impact over `impactLimitBps` even after halving) is skipped → `waiting`.
- A sell whose `minOut` would be under the guard minimum (`GUARD_MIN_NOTIONAL_USDT = 1_000_000n` in
  `lib/config.ts`; the guard is immutable, so a constant is correct) is skipped → `below_guard_min`.
- Sells are counted at their **quote** (the guard counts output, not TWAP) and stop at
  `remainingNotionalUsd × (1 − slippageBps)`: the 1% headroom covers an output above the quote. The last sell is cut
  to fit (if what is left still clears the guard minimum); the rest → `daily_limit`.
- At most `swapsLeft` sells → `no_swaps`.
- `maxUsd` = USDT held + Σ `minOut` of the "max" plan. `usd: "max"` transfers exactly that, so the Max path has no
  float rounding.

Pure function, unit-tested with the measured wallet above as a fixture (expect $30.81, WBTC `price_gap`, CELO
`below_guard_min`), plus: no constraints → max = all; allowance smaller than sells → last sell cut, rest
`daily_limit`; `swapsLeft` 1; a sell cut below $1 is dropped.

### 2. API (`app/api/withdraw-plan/route.ts`)

- New `GET /api/withdraw-plan` (auth cookie, same reads as POST, plus one `sizeByImpact` per held asset; no
  signing data): `{ maxUsd, totalUsd, waiting, resetsAt }`. `resetsAt` is the next 00:00 UTC (the guard's day).
- `POST` accepts `{ usd: number }` or `{ max: true }` and runs the same planner. If `usd > maxUsd` (prices or the
  agent's own trades moved since GET) it returns `409 { error: "over_max", maxUsd, waiting }` instead of
  `daily_limit` / `too_large`, so the form can update in place.
- The response for a valid request is unchanged (`guard`, `usdt`, `transferUsdtRaw`, `sells`), so
  `buildWithdrawCalls` and the confirm step don't change.

GET is called only when the user opens the withdraw section, never by the dashboard's polling: it costs up to
3 × 4 quoter calls.

### 3. Form (`app/dashboard/actions.tsx`, "Withdraw as USDT")

On open (`<details onToggle>`), and again after a successful withdrawal:

```
Checking what you can withdraw today…            (loading, same .loader as the dashboard)

You can withdraw up to $30.81 today        [ Max ]
Amount in USD  [__________]
```

When `maxUsd < totalUsd`, under the headline, one line per reason (muted, `fine`):
- `price_gap`: "WBTC ($6.86) can't be sold right now: its pool price is more than 0.5% below the market price.
  Try again later, or send it as WBTC." (link opens "Send a token" with WBTC preselected)
- `below_guard_min`: "CELO ($0.25) is under the guard's $1 minimum per sale."
- `daily_limit`: "$X is over today's trade allowance. It resets in 5 h 12 min (00:00 UTC)." (`resetText`)
- `no_swaps`: "No swaps left today. They reset in … (00:00 UTC)."

Always: "Up to 1% of what is sold is kept back as price protection and stays in your wallet as USDT."

Input:
- Max fills the field and sends `{ max: true }` on Review.
- Amount > max: inline message under the field, "More than you can withdraw today." with a button
  "Withdraw $30.81 instead"; Review disabled.
- Review on `409 over_max`: the headline updates to the new max and the line says "Prices moved since you opened
  this. You can now withdraw up to $X." The amount stays, so the user decides.
- GET fails (oracle down, RPC error): no headline; Review works as today, with the existing plain errors. A failing
  optional read must not block a withdrawal.

`maxUsd` of 0 (nothing sellable, no USDT): the headline says "Nothing can be withdrawn as USDT right now", the reasons
explain why, Review is hidden, and the Send a token link is shown.

### 4. After a full withdrawal (`app/dashboard/page.tsx`, mix card)

The mix card's drift chip says "… over · sells next" / "… under · buys next" whenever the agent is running and a
weight is out of band, even when the portfolio is under the running floor and the agent will not trade (the status
card correctly says "Waiting for funds"). Gate the chip's "next" wording on `!belowFloor` as well, so after
withdrawing everything the mix doesn't promise trades that won't happen.

## Tests and checks
- Unit: planner cases above (`tests/rebalance/plan.test.ts`).
- Route: GET shape; POST `{ max: true }` transfers `maxUsd`; POST over max → 409 `over_max`; a sub-$1 sell never
  appears in `sells` (`tests/api/withdraw-plan.test.ts`, mocks as today).
- UI: Playwright on a local production build with mocked API at 1440/390 px: loading, max = total, max < total with
  each reason, over-max inline fix, 409 refresh, GET failure fallback, max 0.
- Mainnet, read-only: rerun the simulation script on the wallet above; the planned batch must pass the guard rules
  (each `minOut` ≥ 1 USDT, Σ quote ≤ remaining allowance).
- A real withdrawal on mainnet only with the user's OK for that exact action.

## Open questions
- None blocking. The 1% headroom and the slippage figure reuse `RULES.slippageBps`; if it changes, both follow.
