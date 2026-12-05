# Dashboard: show the agent's next step (P0 visuals, design)

**Intent.** The dashboard shows where the portfolio is, but not what the agent will do next or why it does nothing.
The owner of wallet `0x45a0…` could not tell what "5.4% over target" meant while the agent stood still. Three
additions answer "what happens next, and why" with data the server already computes. No new tables, no new
on-chain reads, no change to what the agent trades.

## Practices adopted (research, 2026-12-05)
- **Simulate before acting** (Rabby and Tenderly show the balance change before signing): every change the owner
  makes, and the agent's next move, is previewed in dollars.
- **Explain inaction** (Trading 212 Pies flag "unbalanced" without saying why, and users learn to ignore it): when
  the agent won't trade, the page says which gaps exist and the size at which they start to trade.
- **Target, actual and tolerance on one scale, with units** (Betterment and Vanguard publish their drift threshold;
  M1 shows target next to actual): drift is in percentage points and dollars.
- No forecasts and no returns: amounts are labelled as estimates at current prices.

## 1. Next check, in the status card
`GET /api/portfolio` adds `gaps: { asset, side, usd }[]`: the orders that would bring each holding to its target,
from `gapOrders()`, the planner's own diff extracted from `planRebalance`. This is before the minimum size, the daily
limit and impact sizing. Sorted largest first. CELO above the 10 kept counts as a sell, as in the planner.

Under the status sentence, a "Next check" block (`nextCheck(d)` in `summary.ts`, tested), shown while running:
- `in_band`, or no gaps: nothing.
- `orders_too_small`: each gap, then a meter with the largest gap against the minimum ("Largest gap $1.05 of the
  $2.00 a trade needs").
- `drift`, `initial`, `cooldown`, `no_notional_left`: the gaps of at least the minimum as "Buy Bitcoin about
  $4.60". Gaps under it read "waits (under $2.00)". A cooldown or limit adds when: "after the 1-hour pause" /
  "after the daily limit resets".

## 2. Change mix preview
Choosing another mix in "Change mix" shows, before Save, the real planner run day by day (`previewRebalance`, as
on `/plan`) on the wallet's investable holdings:
- bars: Now, after each day, Target;
- each day's orders, "Uses $x of the $y daily limit", the pool fee estimate;
- the end state: matches the new mix, or the gaps left under the minimum.

`previewRebalance` gains `running: true`: the portfolio has traded before, so the band check applies from the first
run and the floor is the running one ($20), as in the tick. The daily limit is the guard's `dailyNotionalUsd`.

## 3. Drift in points and dollars
The holding chip reads "5.4 pts over target ($1.90)" or "5.4 pts over ($1.90) · spends next". "within range" is
unchanged. "pts" says it is percentage points of the portfolio, not 5.4% of the target.

## Verification
- Vitest first: `gapOrders` (and the planner still passing), `gaps` in `GET /api/portfolio`, `nextCheck`,
  `previewRebalance({ running })`, chip text.
- Playwright on a local production build with mocked APIs, 1440 and 390 px: real wallet `0x45a0…` numbers
  (`orders_too_small`), a drifted wallet (`drift`), a cooldown, the Change mix preview Growth → Defensive; no overflow,
  no console errors.

## Tasks
1. `gapOrders` + `gaps` in the API.
2. `nextCheck` + status card block.
3. `previewRebalance({ running })` + Change mix preview.
4. Chip in points and dollars.
5. Playwright pass, HANDOFF. Deploy only on the user's OK.
