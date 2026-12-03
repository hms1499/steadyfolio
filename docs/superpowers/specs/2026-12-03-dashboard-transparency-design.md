# Dashboard transparency and control (design)

**Intent.** A user-perspective audit of `/dashboard` (2026-12-03, Playwright on a local production build with mocked
`/api/portfolio`, 1440 and 390 px, running / renewal due / paused / stopped) found no functional bugs. Compared with
similar products, the user can't see what limits they granted and how much is used, which token approvals the guard
holds, what the agent will do next and when, what each trade actually exchanged, what it has cost so far, or how the
portfolio has done. This spec closes those gaps.

**Sources (best practice, not guesses).**
- Spend limits shown as total, spent and reset: Safe Allowance Module fields (amount, spent, resetTimeMin,
  lastResetMin), https://docs.candide.dev/wallet/plugins/allowance-reference/ ;
  https://help.safe.global/en/articles/40842-set-up-and-use-spending-limits
- Approvals listed as token, spender, allowance (limited or unlimited); unlimited approvals called out:
  https://kb.etherscan.com/tokenapprovals , https://www.bitbond.com/resources/token-approval-checker-deep-dive/ ,
  https://revoke.cash/
- Explain state changes caused by the passing of time (visibility of system status):
  https://nngroup.com/articles/visibility-system-status
- Next scheduled run exposed as `nextDueAt` ("next rebalance in"), `status` active/paused, `lastRebalanceAt`:
  https://docs.glider.fi/api-reference/endpoints/v2-get-portfolio.md
- Positions with balance, price, value: https://docs.glider.fi/api-reference/endpoints/v2-get-portfolio-positions.md
- Daily value curve with signed net cash flow per day, money-weighted return, 1d…all windows:
  https://docs.glider.fi/api-reference/endpoints/v2-get-portfolio-performance.md
- Pie shows Invested and Return: https://helpcentre.trading212.com/hc/en-us/articles/22435640547613-Changes-to-pies
- Every executed automation notifies the user by default (in-app, Telegram, email):
  https://help.defisaver.com/features/notify/use-case ,
  https://help.defisaver.com/features/notify/telegram-bot-for-monitoring-your-position
- Session keys: show permissions, caps and expiry; warn before expiry; clear revoke:
  https://portal.thirdweb.com/wallets/session-keys

**Goals.** Phase 1 (before the 7 Dec deadline, items 1–7 and 10–12): every number the user needs to trust the agent
is on the page, from data we already have or can read in the same request. Phase 2 (after the deadline unless the
user decides otherwise, items 8–9): performance since start and opt-in Telegram alerts.

**Non-goals.** No guard change (it is immutable). No new dependency. No charts in phase 1. No email alerts (needs a
provider). No projected or annualised returns, ever.

**Anti-goals.** Never present a past change as a promise or forecast. Never show a performance figure that counts a
deposit as profit. A failing optional read (allowances) must not break the dashboard.

## Phase 1

### API: `GET /api/portfolio` additions
- `limits` gains `dailyNotionalUsd` (`maxN / 1e6`) and `maxSwaps` (`maxS`). `readGuardLimits` already reads both;
  return them too. Existing callers ignore the extra fields.
- `approvals: { asset: AssetId; raw: string; unlimited: boolean }[] | null`: ERC-20 `allowance(wallet, guard)` for each
  token the stop batch would clear (`V1_TOKENS` on a legacy wallet, else `GUARD_TOKENS`), one `multicall` in
  `lib/chain/reads.ts` (`readAllowances`), run inside the existing `Promise.all` (it batches with the other reads).
  `allowFailure: true`; any failure gives `null`. `unlimited` = raw ≥ 2^128 (onboarding approves `maxUint256`; some
  tokens decrement it on use, so test against a threshold, not equality).
- `feesUsd`: sum of `trades.fee_usd` over all of this portfolio's `ok` trades (`repo.feesUsd(portfolioId)`, one SQL
  `sum`), so the total doesn't depend on the 50-row trade list.
- `nextCheckAt` (ISO): see item 5.
- `trades` already returns `amountIn` / `amountOut` (`select *`); the client `Trade` type adds them.

### 1. Daily allowance: used of total
Agent card row "Trade allowance today": `$1.80 of $16.18 used · 22 of 24 swaps left`, with the existing `.meter`
filled by used/total. Status card keeps its short "$X left today". Hidden when `limitsSet` is false.

### 2. Token permissions (approvals)
- Agent card, visible (not under Technical details): "The guard can move these tokens, only through capped swaps:"
  then one row per token: `USDT · unlimited` (or the amount). Spender = guard, linked to Celoscan.
- After Stop (`status === "revoked"`) or with no active session: if every allowance is 0, show "Guard permissions
  removed on all tokens ✓". If any is still non-zero (for example the owner cancelled the second passkey prompt), show
  a warning naming the tokens and a **Remove permissions** button that signs only `buildStopCalls` (one passkey
  confirmation, tagged like every owner batch).
- `approvals === null`: "Couldn't read token permissions right now." No warning, no button.

### 3. Times with time zone and relative time
- `when()` adds `timeZoneName: "short"` (e.g. `Dec 30, 09:16 PM GMT+7`).
- Daily reset: `resets in 5 h 12 min (00:00 UTC)` instead of `resets 07:00 AM`. New `resetText(now)` in
  `app/dashboard/summary.ts`, next to `nextReset`.

### 4. Paused does not stop the access clock
Paused status line: "Paused. The agent is not trading until you resume it. Access still ends on Dec 30; pausing
doesn't extend it."

### 5. Next check, and a late check
- `lastCheckedAt` only moves when the tick locks the portfolio, and `tryLockPortfolio` skips it during the 1 h
  cooldown, a retry backoff (`nextAttemptAt`) and while a trade is pending. So the next check is the tick's own
  `dueAt` (`lib/agent/tick.ts`): max(createdAt, nextAttemptAt, lastRebalanceAt + cooldown, lastCheckedAt + 15 min).
  Extract it as a pure `dueAt(portfolio)` shared by the tick and the API; the API returns `nextCheckAt`.
- Status bar: `Checked 6 min ago · next by 14:31` (`nextCheckAt` rounded up to the next 15-minute run).
- Running portfolio, no pending trade, `now > nextCheckAt + 2 × CHECK_MINUTES`: chip `CHECK LATE` (warn) and the line
  "The agent hasn't checked your portfolio since 13:05. Your funds are safe in your wallet; it trades again when
  checks resume." Never for paused or stopped portfolios (the tick doesn't lock them).
- `checkedText` grows to return `{ text, late }`; pure, tested (cooldown and backoff must not read as late).

### 6. What each trade actually exchanged
Activity legs read `Sold 0.00047 Gold (XAUt0) for 1.80 USDT` / `Bought 0.0000072 Bitcoin (WBTC) for 1.80 USDT`.
Orders never have USDT as the asset: a sell's `amountIn` is the asset and `amountOut` is USDT; a buy's `amountIn` is
USDT and `amountOut` is the asset. Up to 6 significant digits. Pending, failed or missing `amountOut`: keep today's
`Sold $1.80 of Gold`. New `legText(trade)` in `summary.ts`, tested.

### 7. Costs so far
Activity bar: `2 rebalances · fees $0.01` (from `feesUsd`, via `feeText`). Under the list, fine print: "Network fees
are paid in USDT from your wallet. Each access grant also paid Altana about 8.5 CELO, not included here."

### 10. One explanation, in one place
The status card's three-line "+ The agent only swaps…" row becomes one line: `Swap-only access · $14.38 left today ·
ends in 27 days · Verify guard ↗`. The full can / can't rules stay only in the Agent card. The Stop zone keeps its own
consequence text.

### 11. Phone header
Below 480 px the wallet chip reads `0x45a0…A686` only (no `· Switch`), so it sits on one line beside the theme
toggle. `aria-label` stays "Wallet …: switch wallet". One CSS rule; no new component.

### 12. Withdraw review: what will be sold
Review lists each sell: `Sell 0.0005 Gold · at least 1.78 USDT` (`minOut`, USDT decimals; the path ends in USDT), then
`You send` as today. The asset is the path's first token: `pathAsset(path)` in `lib/chain/path.ts` (first 20 bytes
→ `TOKENS` lookup), tested.

## Phase 2 (after the deadline unless the user decides otherwise)

### 8. Change since start (performance)
- Table `portfolio_snapshots (id, portfolio_id, at, holdings jsonb /* investable raw */, prices jsonb, value_usd,
  flow_usd)`. The tick writes at most one per portfolio per hour, after its reads (no extra RPC).
- External flow between two snapshots, per asset: Δraw − Σ(ok trade deltas in between: sell −amountIn asset
  +amountOut USDT; buy −amountIn USDT +amountOut asset) + fees (USDT). The residual, valued at the newer snapshot's
  prices, is `flow_usd` (deposit > 0, withdrawal or send < 0). Residuals under $0.05 count as 0.
- Rejected: indexing ERC-20 Transfer logs (forno log-range limits, many tokens, needs an indexer).
- Dashboard (status card, under the value): `Net deposited $30.00 · Change +$3.12 since Dec 1` and the same for 7
  days. Label: "Past change, mostly from asset prices. Not a forecast." Investable value only (the 10 CELO kept for
  fees is excluded, as in `totalUsd`). Hidden until two snapshots exist.

### 9. Telegram alerts (opt-in)
- Separate user bot (`USER_TELEGRAM_BOT_TOKEN`); the team bot stays private.
- Dashboard: "Get alerts on Telegram" opens `https://t.me/<bot>?start=<token>`; the token is random, stored hashed with
  a 15-minute expiry, one per wallet.
- `POST /api/telegram` (checks `X-Telegram-Bot-Api-Secret-Token`): `/start <token>` saves `users.telegram_chat_id`;
  `/stop` clears it. The dashboard shows "Telegram alerts on · Turn off".
- Every user notification already written (trade, session invalid, renewal due) is also sent to the linked chat;
  a send failure is logged, never retried into a loop, never blocks the tick.
- The chat id is personal data: deleted on Turn off and on Stop.

## Testing
- TDD for every pure helper: `resetText`, `dueAt` (tick behaviour unchanged: existing tick tests stay green),
  `checkedText` (late), `legText`, `pathAsset`, the unlimited threshold, and
  (phase 2) the flow residual. Extend `tests/app/dashboard-summary.test.ts`, `tests/chain/path.test.ts`,
  `tests/api/portfolio.test.ts` (new fields, `approvals: null` on a failed read).
- `npm test`, `npm run lint`, `npm run build`; Playwright on a local production build with mocked API at 1440 and
  390 px for running, due, paused, stopped, stopped-with-approvals-left, check late: no overflow, no console errors.
- Live: Remove permissions and Withdraw need a real passkey; the user tests them.

## Rollout
One commit per item. Deploy only with the user's OK, from a clean `git archive` export, as before.
