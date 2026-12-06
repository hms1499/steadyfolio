# Handoff

Living status file so any agent (any vendor) can pick up where the last one stopped.
**Update it before you stop**: move finished items, rewrite "Next step", add what you learned that the code does not show.

Last updated: 2026-12-06: **production serves `608bd82`** (deployment `steadyfolio-1391phytf`, user OK, clean `git archive` export, `main` pushed): after a withdraw or a send, the dashboard shows "View on Celoscan ↗" instead of the raw tx hash, which overflowed the card (user report). The first `vercel deploy --prod` returned "Not authorized" again; the retry succeeded. Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve` 200; portfolio and withdraw-plan 401 without auth, tick GET 405; the served dashboard chunk contains "View on Celoscan" and no ". Transaction ". Not yet seen after a real send. Before: 2026-12-05: **production serves `c0e07c3`** (deployment `steadyfolio-qdikfatk6`, user OK, clean `git archive` export, `main` pushed): dashboard next-step visuals P0 (see its section below). Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve` 200; portfolio and withdraw-plan 401 without auth, tick GET 405; served dashboard chunks contain "No trade on the next check", "a trade needs", "What changing to", "from the next check" and " pts ". Not yet seen with a real wallet. Before: 2026-12-05: **production serves `5e834ed`** (deployment `steadyfolio-r2bg9cuzz`, user OK, clean `git archive` export, `main` pushed): mix change audit fixes and dashboard owner actions QA fixes (see their sections below). A first `vercel deploy --prod` (`steadyfolio-4dfuiyp7e`) also finished Ready from the same export; the second holds the alias. Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve` 200; portfolio and withdraw-plan 401 without auth, tick GET 405; served dashboard chunks (now under `_next/static/immutable/`) contain "Access ended, so the agent", "This review is out of date", "allows at most", "spends" and "Couldn't copy". Not yet exercised with a real passkey. Before: 2026-12-04: **production serves `dde5ba1`** (deployment `steadyfolio-3270l9skm`, user OK, clean export, `main` pushed): the `/plan` preview shows the same daily limit as `/approve`. Checks: `/`, `/start`, `/dashboard`, `/plan`, `/deposit`, `/approve` 200; portfolio and withdraw-plan 401 without auth, tick GET 405; a mocked onboarding run on production shows "Uses $25.28 of the $25.28 daily limit" and blocked nothing. Before: 2026-12-04: **production serves `f56fdb7`** (deployment `steadyfolio-rc85zf6pl`, user OK, clean export, `main` pushed): fixes Activity rows that `a30ea6b` centred (its `.row:has(> .lnk)` centring hit the column rows; now `.row.col` and `.row:not(.col):has(> .lnk)`, reported by the user on production). Checks: `/`, `/start`, `/dashboard`, `/plan`, `/deposit`, `/approve` 200; portfolio and tick 401 without auth; served CSS has the new rules and not the old one. Before: 2026-12-04: **production serves `ffb966b`** (deployment `steadyfolio-lsdkwdy1n`, user OK, clean `git archive` export with only `.vercel/project.json`, `main` pushed): UI/UX audit fixes (see below). Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve`, `/tokens/usdt.png` 200; withdraw-plan, portfolio and tick 401 without auth; served assets contain "Tried to ", "Nothing was traded", `.tech>summary:after` and `.row:has(>.lnk)`. Before: 2026-12-04: **production serves `b252d65`** (deployment `steadyfolio-dvxddx0jr`, user OK, clean `git archive` export with only `.vercel/project.json`, `main` pushed): withdraw maximum and token icons (see below). The first `vercel deploy --prod` returned "Not authorized" again; the retry succeeded. Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve` and the five `/tokens/*` icons 200; withdraw-plan GET, portfolio and tick 401 without auth; served dashboard chunks contain "You can withdraw up to", "Checking what you can withdraw today", "no trade limits for this wallet" and `tokens/usdt.png`. Not yet exercised with a real passkey. Before: 2026-12-03: **production serves `ad0d0cf` again** (`vercel promote steadyfolio-qtb6t38vv`, user decision: keep phase 1 in production, undo the rollback). Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/deposit`, `/approve` 200, portfolio and tick 401 without auth, served chunks contain "Remove permissions" and "Trade allowance today", no old "Sells first". The withdraw issue the user reported is still undescribed: ask for details first. Before: 2026-12-03: **production rolled back to `9253a67`** (`vercel rollback` to `steadyfolio-6z8euba80`, user request: the new withdraw did not behave as the user expected; details pending). `main` still holds the phase 1 commits up to `b3a6f57`. After a `vercel rollback`, new production deploys are not auto-assigned to the domain until one is promoted (`vercel promote`). Served chunks checked: old "Sells first" copy back, no "Remove permissions". Before: 2026-12-03: **production served `ad0d0cf`** (deployment `steadyfolio-qtb6t38vv`, user OK, clean `git archive` export, `main` not pushed): dashboard transparency phase 1 and the Stop order fix. Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/deposit`, `/approve` 200, portfolio and tick 401 without auth, served chunks contain "Remove permissions", "Trade allowance today", "CHECK LATE", "Swap-only access". User to test Remove permissions and the withdraw review with the real passkey. Before: 2026-12-03: **production serves `9253a67`** (deployment `steadyfolio-6z8euba80`, user OK, clean `git archive` export, `main` pushed): only the current wallet is shown. Checks: `/`, `/start`, `/wallets`, `/dashboard` 200, portfolio 401 without auth, served chunk has the new copy. Before: 2026-12-03: **production serves `1c84e80`** (deployment `steadyfolio-cz6kw9xcw`, user OK, clean `git archive` export, `main` pushed): adding a wallet that never transacted, one-column wallet list. Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/deposit`, `/approve` 200, portfolio 401 without auth, served chunk has the new error text. Before: 2026-12-03: **production serves `76665fb`** (deployment `steadyfolio-3g5nx433w`, user OK, clean `git archive` export, `main` pushed): passkey sheet after signing, returning users skip "Continue with", wallet switcher `/wallets` (see below). Checks: `/`, `/start`, `/wallets`, `/dashboard`, `/plan`, `/deposit`, `/approve`, registration 200; tick and portfolio 401 without auth; served chunks contain "Your wallets", "Confirmed on your device" and `steadyfolio.wallets`. The first `vercel deploy --prod` returned "Not authorized" again; the retry succeeded. Not yet exercised with a real passkey. Before: 2026-12-03: **production serves `1d1d264`** (deployment `steadyfolio-5uriibqlr`, user OK, clean `git archive` export; `main` pushed to GitHub): nearhackathon-style landing, light/dark toggle, page transitions, README restructure (see below). Checks: `/`, `/start`, `/dashboard`, `/plan`, `/deposit`, `/approve`, registration 200; tick and portfolio 401 without auth; the served landing has "At a glance", the guard table with `0xa010…b5D1`, the theme toggle and the live-proof row ("2 rebalances so far · latest 2 Dec, 02:13 UTC"); Playwright on production saw a `nav-forward` view transition from `/` to `/start`. Before: 2026-12-03: **production serves `19cf002`** (deployment `steadyfolio-5vv6i6eby`, user OK, clean `git archive` export): landing unslop polish (see below). Checks: `/`, `/start`, `/dashboard`, `/plan`, registration 200; tick and portfolio 401 without auth; the served landing has the new headings and "Questions", the live-proof row, and the served CSS has the 600-weight h1 and the hairline live row. Before: 2026-12-03: **production serves `821e019`** (deployment `steadyfolio-155mkwk16`, user OK, clean `git archive` export): both landing critique passes (see below). Checks: `/`, `/start`, `/dashboard`, `/plan`, registration 200; tick and portfolio 401 without auth; the served landing has the new FAQ, the Simulation tag and the live-proof row reading the production DB ("2 rebalances so far · latest 2 Dec, 02:13 UTC", Celoscan link 200). A first `vercel deploy --prod` (`steadyfolio-ij6vtayg8`) also finished Ready from the same export; the second one holds the alias. Before: 2026-12-03: **production serves `26b7a44`** (deployment `steadyfolio-niagnwnnx`, user OK, clean `git archive` export): dashboard audit fixes (see below). Checks: `/`, `/start`, `/dashboard`, `/plan`, registration 200; tick and portfolio 401 without auth; the served CSS and JS contain the new rules (`.phone-only`, `.fine`, underline offset, "under $0.01", `visibilitychange`). The first `vercel deploy --prod` again returned "Not authorized" and the immediate retry succeeded. Before: 2026-12-02: **production serves `6180c33`** (deployment `steadyfolio-2g1380g0z`, user OK, clean `git archive` export): ghost/danger hover fix and dashboard edges aligned with the header (see UI polish below), on top of `89aad83`. Checks: `/`, `/start`, `/dashboard`, `/plan`, registration 200; tick and portfolio 401 without auth; the served CSS contains the new rules. 282 Vitest tests (5 skipped), lint and build passing. Earlier: `89aad83` was deployment `steadyfolio-6fxlizhl4`; its first `vercel deploy --prod` attempt returned "Not authorized" (a `missing_files` upload race) and the immediate retry succeeded.

The text-free brand mark is available in `public/steadyfolio-mark.svg` and as a transparent 1024 px PNG of the same name. Both use the light-theme spot, foreground and line colors. The shared onboarding and dashboard header uses the SVG beside the wordmark. The root favicon contains 16, 32 and 48 px versions of the mark.

The [protected logo Preview](https://steadyfolio-riht8tr59-hms1499s-projects.vercel.app) is Ready at application revision `9cd75d1` with `AGENT_PAUSED=true`. The deployed home and dashboard both returned HTTP 200 and referenced the new header mark and favicon. Both served assets matched the committed files byte for byte.

The [protected landing page Preview](https://steadyfolio-a2k6ycwms-hms1499s-projects.vercel.app/landing) is Ready at application revision `60f41c7` with `AGENT_PAUSED=true`. Chrome verified all three steps and their weights, the final Growth state, manual selection during playback, and reduced motion. A click immediately after HTML delivery, before interactivity was ready, did not stop playback. The [desktop](design/landing/review-desktop.png) and [mobile](design/landing/review-mobile.png) captures show the implemented design. Since 2026-12-01 the landing page is the home page `/`, onboarding starts at `/start`, and `/landing` redirects (308) to `/`; `/approve` sends a fresh underfunded setup back to `/deposit` but never a started one (it has spent CELO on fees). Checked locally on a production build with Playwright (11 checks) and deployed to production.

On entry, the preview shows Defensive, Balanced and Growth in order, with 1.8 seconds between selections. It stops at Growth or on manual selection. Reduced-motion users start on a static Defensive preview.

The preset preview draws its target weights from application configuration. Its interaction is informed by [Trading 212 Pies](https://www.trading212.com/auto-invest). The example of a six-point allocation drift follows the explanatory approach in [Wealthfront's rebalancing guide](https://support.wealthfront.com/hc/en-us/articles/209353766-How-often-do-you-rebalance-Wealthfront-Portfolio-accounts). The wallet controls section makes owner permissions explicit, inspired by [Safe's allowance example](https://docs.safe.global/home/ai-agent-quickstarts/agent-with-spending-limit). All displayed rules describe Steadyfolio.

### Live Altana fee (2026-12-06, branch `feat/live-altana-fee`, not merged, not deployed)

A user with 19.5 CELO was refused a first grant ("needs about 24.234412 CELO"). Altana did not change: the KeyStore
fee is still $0.50 per key, charged in CELO through Chainlink CELO/USD, and CELO fell ~23% (8.46 → 11.2 CELO per key).
Spec `docs/superpowers/specs/2026-12-06-live-altana-fee-design.md` (user chose option B: live fee everywhere,
reserve included; option a: the setup deposit does not cover the renewal reserve), plan
`docs/superpowers/plans/2026-12-06-live-altana-fee.md`, executed inline. `readRegistrationFee` (`lib/chain/reads.ts`,
Controller `0x47bA…fd1D6`) feeds `celoNeeds` (`lib/rebalance/fees.ts`): setup = fee × 2.4, renewal = fee × 1.2,
reserve = max(10, ceil(renewal × 1.25)) CELO. Today: setup 26.7, renewal 13.4, reserve 17. `investable(h, keepWei)`
takes the reserve everywhere; `/api/holdings` and `/api/portfolio` return `celoFees`. A failed read keeps all CELO
(the tick and withdraw sell no CELO, no retry/alert), `POST /api/session-key` answers 503, the deposit gate and Move
stay closed, copy falls back to "$0.50, paid in CELO". Static and future-dated copy (landing, onboarding sheet,
`.ics`) uses the $0.50 wording. Checks: 384 tests, lint 0 errors, build OK, mainnet read OK, local paused dev server
served `celoFees` and the new landing copy. Next: the user tests locally (`AGENT_PAUSED=true`), then decides merge into
`main` and deploy (clean `git archive` export).

### Wallet `0x45a0…A686` on Growth (2026-12-04)

The user switched the portfolio from Balanced to Growth on the dashboard at about 11:11 GMT+7 (deliberate). The agent
moves toward it on its next checks within the $20.47 daily limit; WBTC may wait while its pool price gap exceeds 0.5%.

### Mix change audit (2026-12-05, `16d5ebd`, `721611d`, `1002bb7`; deployed with `5e834ed`)

Wallet `0x45a0…A686` verified against Celoscan, the production guard and its `notifications` rows: both Dec 4 trades
(WBTC $4.57 at 04:15 UTC, WETH $2.01 at 05:31) used Growth targets (the 05:31 notice's 8.73% drift matches Growth,
Balanced would have sold WBTC), carry the attribution tag and were notified once each. The 04:15 batch came back
`pending` and was settled by the next tick's `recoverAttempt` at 04:31 (so its notice has no drift %); the cooldown ran
from that settlement, hence 05:31. Since then the planner skips with `orders_too_small` ($35 portfolio, every gap < $2).

Fixed: the holding chip followed the band only and said "over · sells next" while the planner skipped (now
`holdingChip`, with spends/refills for USDT); Activity explained old trades with today's targets (`whyText` drops the
percentage); a mix change left no record (PATCH adds a "Mix changed from X to Y" notice). Accepted, not fixed: a PATCH
during an in-flight tick lets that tick trade on the old targets; repeated switching is bounded only by the cooldown and
the daily limit. Local `.env.local` `GUARD_ADDRESS` still points at guard v1, so local scripts read the wrong limits.

### Dashboard next-step visuals, P0 (2026-12-05, `e6390ec`..`8623884`; deployed with `c0e07c3`)

Spec: `docs/superpowers/specs/2026-12-05-dashboard-next-step-visuals-design.md` (research: Rabby/Tenderly
simulation, Trading 212 "unbalanced", Betterment/Vanguard thresholds, Safe allowances, Revoke.cash value at risk).
`gapOrders()` (the planner's diff, extracted from `planRebalance`) feeds `gaps` in `GET /api/portfolio`; the status
card's "Next check" block (`nextCheck` in `summary.ts`) lists each gap with what the next check does, or on a skip a
meter of the largest gap against `minTradeUsd`. Change mix previews the new mix with `previewRebalance({ running:
true })` (band check and running floor from the first run) in `app/dashboard/mix-preview.tsx`, reusing `Bar` from
`/plan`. Drift chips read "5.4 pts over ($1.90)". Checked on a local production build with Playwright and mocked APIs
(`.playwright-mcp/qa-p0.js`) at 1440/390: skip, drift, cooldown, in band, Growth → Defensive preview (sell BTC $6.00,
ETH $3.11, one day); no overflow, no console errors. P1 (access timeline, can/can't summary, running costs) and P2
(before/after per trade, value chart from snapshots) are not started.

### Dashboard owner actions QA (2026-12-05, `c7d6d3a`..`21442c4`; deployed with `5e834ed`)

Spec: `docs/superpowers/specs/2026-12-05-dashboard-actions-qa-design.md`. Fixed: the tick's claim also requires the
preset it planned with (a pause was already refused there, a mix change was not); a live portfolio whose session
ended reads "Access ended…" instead of "Stopped." and keeps Stop for good (one confirmation, clears approvals);
`exclusive()` allows one owner action at a time across cards and each card disables its buttons while its action
runs; a withdraw review within 30 s of its sells' deadline is refused before the passkey; Send rejects input more
precise than the token and shows `formatUnits(raw)`; Stop's result stays in the agent column; Copy resets after 2 s
and reports a clipboard failure. Checked on a local production build with Playwright and mocked APIs (script
`.playwright-mcp/qa-actions*.js`, gitignored): one PATCH per double click and none from another card meanwhile, the
expired-session layout at 1440/390 px, no overflow, no console errors. A local build has no
`NEXT_PUBLIC_ATTRIBUTION_CODE`, so owner batches there fail with "attribution code not set" (expected). Not exercised
with a real passkey: Stop without a session, the withdraw expiry, Send.

### Daily limit in the `/plan` preview (2026-12-04, deployed with `dde5ba1`)

The first-rebalance preview showed the daily limit after the grant fee ($25.04 on a $50 + 20 CELO wallet) while
`/approve` and the server (`app/api/session-key/route.ts`) set it from the wallet before the fee ($25.28).
`previewRebalance` takes `capUsd`; the preview passes 50% of `totalUsd`. Demo-video material is kept outside the repo
(user decision 2026-12-04).

### UI/UX audit (2026-12-04, `7884ffe`, `a30ea6b`, deployed with `ffb966b`)

Playwright on a production build with mocked APIs:
- every page at 1440 / 768 / 390 px, light and dark;
- dashboard states running, paused, stopped, renewal due, below floor, first allocation, and the 401/404/500 errors;
- the four phone tabs.

The scripted checks covered overflow, elements outside the viewport, clipped text, tap targets under 24 px, nameless controls, broken images and console errors. Screenshots were reviewed by eye.

Fixed:
- Activity listed notices above newer trades: `activityFeed` sorts them newest first.
- A failed trade read "Bought $8.00 of Gold"; it now reads "Tried to buy…", and a pending trade "Buying…" (`legText`). The error now shows as "Nothing was traded (reason)."
- `.lnk` links inside sentences forced a 44 px line, which pushed the status card's "+" and the "Verify guard" line apart. They are now inline; standalone links keep 44 px. Rows that hold a link centre it.
- Collapsible `.tech` sections (Withdraw, Send, Change mix, Technical details) had no expand marker. They now show + / −.
- On phones, Money and Agent sat 16 px lower than Home and Activity because the empty grid column still took a gap.
- The landing's "Open app" wrapped to two lines at 390 px.
- Tap targets under 24 px: the header wallet chip (now 35 px), "How rebalancing works" on `/plan`, and "Read the contract" on the landing.

Remaining flags are acceptable: inline "Verify guard" (WCAG 2.5.8 inline exception), and controls inside closed `<details>` showing as nameless.

### Withdraw maximum and token icons (2026-12-04, `8bf4513`..`b252d65`, deployed to production)

Specs `docs/superpowers/specs/2026-12-04-withdraw-max-design.md` and `2026-12-04-token-icons-design.md`; plan `docs/superpowers/plans/2026-12-04-withdraw-max-and-token-icons.md`, executed inline.

- **Why:** measured on mainnet wallet `0x45a0…a686` (read-only), the old withdraw only worked up to the USDT on hand. Any sale failed on-chain, because the planner sold sub-$1 amounts (CELO $0.25, first on Balanced) that the guard's 1 USDT `minNotional` reverts. WBTC's sell quote sat 72 bps under TWAP at every size, so `too_large` ("try a smaller amount") was wrong advice.
- **Planner:** `planWithdrawToUsdt` (`lib/rebalance/plan.ts`) plans around every guard rule:
  - sells under `GUARD_MIN_NOTIONAL_USDT` are raised to the minimum or dropped;
  - quotes stay within the remaining allowance × 0.99;
  - at most `swapsLeft` sells;
  - assets over the impact limit (`sellQuotes` in `lib/agent/size.ts`) wait.

  It returns `maxUsd` and `waiting` (reasons `price_gap`, `below_guard_min`, `daily_limit`, `no_swaps`). Partial sells round up so the user gets the requested amount.
- **API:** `GET /api/withdraw-plan` returns `{ maxUsd, totalUsd, waiting }`. `POST` takes `{ usd }` or `{ max: true }`, returns `409 over_max` with the new max, and builds calls straight from the plan.
- **Form:** when it opens it shows "You can withdraw up to $X today" with Max, one line per waiting reason (`waitingLine`), "Send WBTC as it is", an inline over-max fix and a refresh on 409. If the read fails, the form works as before.
- **Mix card:** no "sells/buys next" while the portfolio is under the floor.
- **Token icons:** `TokenIcon` (`app/_components/token-icon.tsx`) shows the owner's 64 px files in `public/tokens/` (xaut0/wbtc/weth .png, celo.jpg). USDT logo added the same day (`usdt.png`), so every asset has one and `TOKEN_ICONS` is a full `Record<AssetId, string>`. No source file for the logos (user decision 2026-12-04). README `docs/images/plan.jpg` refreshed.
- **Checks:**
  - 345 Vitest pass, lint 0 errors (warnings only in `.playwright-mcp/` scratch), build pass.
  - Playwright on a production build with mocked API at 1440/390, light/dark: every form state, icons at every place, no overflow, no `/tokens/` 404.
  - Mainnet read-only (02:48 UTC): wallet max $30.76, sells WETH + XAUt0, every `minOut` ≥ 1 USDT, Σ quote $13.59 ≤ $20.26; WBTC `price_gap`, CELO `below_guard_min`.
- **Final review** (fresh reviewer, fuzzed 20k random wallets, no guard-rule violation). Fixed in `13b4095`: one line per waiting reason; `no_limits` instead of a false "resets" line when the guard has no limits; the max reloads on every open.
- **Deferred minors:**
  - A cut sell's quote is scaled linearly. With high impact the real notional could pass the 1% headroom.
  - `GUARD_MIN_NOTIONAL_USDT` sits between `CELO_KEEP` and its JSDoc.
  - A tick between POST and the passkey can spend the allowance, and the batch then reverts.
  - The 409 message shows in the success style.
  - A halved asset's remainder is labelled `price_gap`.
- **Not exercised:** a real withdrawal with a passkey.
- **Next:** user to try the withdraw form with the real passkey; deferred minors above.

### Dashboard transparency, phase 1 (2026-12-03, `3fbc7ee`..`ad0d0cf`, deployed to production)

User-perspective audit of `/dashboard` (Playwright, local production build, mocked API, 1440/390 px, four states): no functional bugs; gaps in transparency and control. Spec: `docs/superpowers/specs/2026-12-03-dashboard-transparency-design.md`. Phase 1 (items 1–7, 10–12, before the deadline): allowance used of total, guard token approvals with a Remove permissions action when any is left after Stop, time zones, paused copy, next/late check from the tick's `dueAt`, token amounts per trade, total fees, one guard explanation, phone header chip, withdraw review per sell. Phase 2 (8 performance since start from hourly snapshots, 9 opt-in Telegram alerts) after the deadline unless the user decides otherwise. Learned: `lastCheckedAt` only moves when `tryLockPortfolio` locks a runnable portfolio (not during cooldown, backoff or a pending trade), so "late" must compare against `dueAt`, not `lastCheckedAt`. Plan `docs/superpowers/plans/2026-12-03-dashboard-transparency-phase1.md`, executed inline: `GET /api/portfolio` returns `limits.dailyNotionalUsd/maxSwaps`, `approvals` (`readAllowances`, null on a failed read or no guard; v1 tokens against `GUARD_V1` for legacy), `feesUsd` (`repo.feesUsd`), `nextCheckAt` (`dueAt` in `lib/agent/due.ts`, shared with the tick). Dashboard: allowance used/total with meter, guard token permissions, Remove permissions after Stop when any allowance is left (owner batch `buildStopCalls`, only on a revoked portfolio), time-zone offsets and "resets in … (00:00 UTC)", paused copy, "next by" and CHECK LATE, token amounts per leg (`legText`), total fees, one-line access summary, phone chip without "· Switch" under 480 px, withdraw review per sell (`pathAsset`). Checked on a local production build with mocked API at 1440/390 px (running, due, paused, stopped, stopped with leftovers, late, approvals null): no overflow, no console errors. Stop order changed (user OK, `stopSteps` in `app/dashboard/stop.ts`): pause → revoke session → mark revoked → clear approvals, so cancelling the approvals prompt leaves a stopped portfolio with Remove permissions instead of a paused one with a dead session key (before, Resume was offered with a revoked key). Owner actions reload after a failed step too. Not exercised with a real passkey: Remove permissions (test: Stop, confirm prompt 1, cancel prompt 2), the new withdraw review. Next: user OK to deploy; phase 2 (performance, Telegram) after the deadline.

### Landing rebuild (2026-12-02, deployed to production at `2b0b741`)

Built from the approved [design canvas](https://claude.ai/artifact/SwyjCqen4f6WPTn6kMBNC7) at `9a4f7a7`. The hero keeps the uppercase kicker and serif italic accent ("Pick your mix. *Stay steady.*", Instrument Serif scoped to `app/page.tsx`). The demo beside it plays a +35% gold rally, sell then buy waves and the return to target when it scrolls into view; a gold price slider shows the 5/25 band (`app/_landing/demo.ts`, tested). How it works lights four steps along a rail; wallet controls, FAQ and a dark closing band follow. Copy: users pick one of three presets, confirm setup twice, guard v2 link. Checked on a local production build with Playwright at 1440 and 390 px (no horizontal scroll, slider by keyboard, in-band +20% vs out-of-band +30%). `portfolio-preview.tsx` is no longer imported. Body text uses `--font-sans` (Schibsted Grotesk) from `app/layout.tsx`, committed in `60c7598`. Deployed from a clean export (`git archive`) of `2b0b741`: `/`, `/start`, `/dashboard`, `/plan` and the registration returned 200, tick 401 without a token; Playwright on production saw the hero demo settle, all four steps light up and no console errors.

### Homepage design review (2026-12-02)

Reviewed `/` in Chromium at 1440 and 390 px alongside [Altana](https://www.altana.network/?for=individuals). Production served the four-asset homepage with the guard v2 link. At 390 × 844 px the setup CTA and preset buttons were visible on entry, the second row of weights sat below the fold, and Wallet controls started at y=1473. Manually selecting Balanced updated its preview to 40/25/20/15.

If homepage changes are requested, keep the cream palette and allocation stack. First make the three presets explicit in the hero and surface wallet ownership, swap-only access and revocation beside the setup CTA. Then show the gold drift example as target → price move → rebalance action, and pair the verified guard link with a labeled builder transaction from `docs/verification-results.md`. Surface the funding requirements before wallet creation. Review only, with no application changes.

The revised mockup was benchmarked against [Trading 212 Pies](https://www.trading212.com/auto-invest), [Composer](https://www.composer.trade/), [DeFi Saver](https://defisaver.com/), and Altana. The next proposed iteration leads with automatic rebalancing, lets visitors simulate one allocation drift before opening a wallet, and surfaces the confirmed builder trade just below the hero. Present the 30 USDT portfolio minimum and the 19 CELO setup funding requirement as separate amounts with distinct purposes.

The latest mockup keeps the cream palette and 3D preset preview, removes the builder transaction and funding callouts, and plays one gold rebalancing example under How it works. The frontend-design review checked 320, 390, 736, and 1024 px in Chromium, keyboard focus, and reduced motion. When porting, keep the existing `/start` destination, update the stale asset mix in `app/layout.tsx`, and correct the deposit copy (the planner excludes the first 10 CELO from rebalancing, while the deposit text says 1 CELO). Keep the deposit threshold and reserve policy separate. Use `PRESETS` for preview weights and clarify the example and gold disclosure for mobile readers.

### Dashboard IA rework (2026-12-02, `2e4dc99`..`89aad83`, deployed to production)

From an Impeccable critique (23/40; archive `.impeccable/critique/`, git-ignored). Left column = what is happening: status card (status chip + "Checked N min ago" from `portfolios.last_checked_at`, status sentence, value, safety strip with Verify link, allowance, access end, renewal/limit notes, one next step: Start again / Move / Grant again / Resume / Renew + Pause), mix (Change mix in a `<details>`), activity (`whyText`: which holdings were over/under target). Right column = money (add, withdraw as USDT, "Send a token" via `buildSendCalls`), agent access (renewal collapsed until ≤7 days or `needsLimitUpdate`), separate Stop zone. Phone tabs Home/Activity/Money/Agent. Pause/Resume is a server PATCH (no passkey). After Stop, `GET /api/portfolio` returns the newest (revoked) portfolio read-only, so balances stay visible and tokens can be sent by the owner. `--spot` is now `#005aa8` (AA on `--surface`). Checked with mocked data at 1440/390 px (running, renewal due + drift, paused, stopped): no horizontal overflow. Not exercised with a real passkey: Send a token, Pause, Start again after a real Stop. Critique scores 23 → 24 → 24 (fresh reviewer each run; rendered detector findings 31 → 3 → 1). Second pass fixes: money in Plex Mono, band-aware drift chips with range marks on the meter, plain network errors, neutral stopped state ("holdings"), one Renew CTA, Withdraw collapsed, headings, `--danger` `#a82c20`.

### UI polish (2026-12-02, `58fb1d9`..`6180c33`, deployed to production)

Ghost and danger buttons lost their text on hover (the base `.btn:hover` color `--on-spot` outranked `.btn.ghost`); fixed, checked with computed styles in Chromium. Added hover borders on preset options and text links, and a 0.3 s fade-in on `.dash` (off under reduced motion). Dashboard edges now match its header at every width: both use `max(var(--gutter), (100% - 1400px) / 2)` like the landing page (was a centered 1200 px box, 120 px inside the logo at 1440). The `.top:has(+ .page.wide)` rule must stay its own rule: inside a selector list with `.page.wide` the build dropped it. Skipped on purpose: framer-motion, a command palette and animated counters (new dependency, five routes, no live-updating values).

### README restructure (2026-12-03, `38bc342`, pushed)

User request: README shaped like github.com/Datwebguy/scrim. Centered logo/title/tagline, quick links, badges, hero screenshot, a note for judges (Altana proof links), plain-language intro, "What you can do" table, how-to steps, a 2×2 screenshot grid (`docs/images/`, taken from a local production build; the deposit page's address and QR are blurred so no one funds the builder's wallet from the README), then the existing technical sections. Deploy and operations moved to `docs/OPERATIONS.md`. Screenshots show the new landing, so refresh them if the UI changes. No dashboard screenshot: it needs a passkey sign-in.

### Only the current wallet is shown (2026-12-03, user decision, deployed with `9253a67`)

After testing the list, the user decided several wallets on screen confuse users: `/start` and `/wallets` now show only the current wallet; switching goes through "Add a wallet you already have" (passkey) or "Create a new wallet". `steadyfolio.wallets` is still kept for the never-transacted fallback in `start-page.tsx`. Spec revised. User-tested on production with real passkeys (2026-12-03): switching wallets through "Add a wallet you already have" works.

### Wallet switcher (2026-12-03, deployed with `76665fb`)

User case: a user made a second wallet and portfolio, then found money left in the first one. Design: `docs/superpowers/specs/2026-12-03-multi-wallet-switcher-design.md` (approach A, picked by the user; passkey sign-in on another device stays open as approach B). The browser keeps every wallet in `steadyfolio.wallets` (`saveWallet` / `useWallets` in `lib/altana/browser.ts`, tested); `steadyfolio.wallet` stays the current one. `/start` and the new `/wallets` render `app/start/start-page.tsx`: a list with each wallet's value; tapping one makes it current and goes to `setupDestination` (active → dashboard via its setup cookie, no passkey). `/start` still opens the current active wallet by itself; `/wallets` (the dashboard's "0x… · Switch" chip) never does. A query flag did not work: the router keeps the visited `/start` in a hidden Activity with its old state. `GET /api/portfolio` now returns `wallet`; the dashboard hides everything when it differs from the browser's current wallet and offers to open the current one. New passkeys are named "Steadyfolio · 3 Dec 2026". Checked on a production build with Playwright and mocked APIs (auto-open, switch chip → list with values, open a wallet without setup → `/deposit`, mismatch card, back to the active wallet, a browser with only the old single-wallet key). Follow-up (user test, deployed with `1c84e80`): "Add a wallet you already have" on a wallet that never made a transaction fails in the SDK (`recoverFromPasskey` needs the admin key in KeyStore, written by the first transaction); `unusedWallet` in `app/_components/shell.tsx` (tested) reads the address from that error: a listed wallet is opened instead, any other gets a plain message. The list has its own one-column `.wallets` style (the `.presets` grid wrapped addresses at 1200 px+). Checked with a stubbed passkey and the real Celo KeyStore read. Not done: removing a wallet from the list; wallets from another browser still cannot open an active portfolio (no sign-in there).

### Returning users skip "Continue with" (2026-12-03, deployed with `76665fb`)

User request: an onboarded user reopening the app had to click "Continue with 0x…" on `/start`. Now `/start` runs `setupDestination` on load when a wallet is stored: an active setup goes straight to `/dashboard` (the setup cookie mints the auth cookie, no passkey), any other state stays on the page (so the rail's "Create wallet" link still works mid-setup). The button reads "Opening your wallet…" while it checks. The trade-off (no way to reach another wallet) is solved by the wallet switcher below. Checked on a production build with Playwright and mocked APIs: active → `/dashboard` with the dashboard POST; none → stays with "Continue with 0x45a0…a686".

### Passkey sheet after signing (2026-12-03, deployed with `76665fb`)

User report: on `/approve` the screen "stopped" after the first passkey; a reload, then Continue setup, finished it. Wallet `0x37AA…8F95` on Blockscout: grant `0x8749…` at 07:16:44 UTC, owner batch `0x99ce…` 25 s later, first rebalance 07:31:19: nothing failed. Cause: after the passkey signs, `grantSession` still waits for the relay, for the key to be visible (≤30 s) and a fixed 12 s (`RELAY_CATCH_UP_MS`), while the sheet kept saying "Confirm on your device · Step 1 of 2". Fix: `signerOf(wallet, onSigned)` (`signedGet` in `lib/altana/browser.ts`, tested) switches the sheet to "Confirmed on your device" + `SIGNED_TEXT` as soon as the assertion returns, on `/approve` (via `trackedSigner`) and every dashboard owner action. Not checked with a real passkey; the second prompt still opens without a fresh tap (whether Safari blocks that is unverified: this wallet's second prompt went through).

### Page transitions (2026-12-03, deployed with `1d1d264`)

User request. React `<ViewTransition>` (no new dependency, no config flag in Next 16.4) in the root layout (`app/_components/page-transition.tsx`): forward navigations (landing CTAs, onboarding next steps, setup destinations, dashboard "Start again") slide content left, back links (Back, finished rail steps, logo, "Back to wallet") slide right; redirects, browser back and refreshes swap instantly. The top bar / landing header (`site-header`) and the onboarding rail (`onb-rail`) stay put. It must animate as an update in the layout: with `cacheComponents` the router keeps the old page in a hidden `<Activity>`, so per-page enter/exit never fire (checked: `startViewTransition` was never called). Its children sit in a wrapper `<div>` because React overwrites the `view-transition-name` of its direct children. Checked on a production build (`next start`) in Chromium: types `nav-forward` / `nav-back` reach `startViewTransition`, a frame at 200 ms shows the content mid-fade with the header and rail still; no console warnings. Reduced motion zeroes the durations. Browsers without the View Transitions API navigate as before.

### Landing restyle on the nearhackathon.com layout (2026-12-03, `aa7ef61`, deployed with `1d1d264`)

User request: make the landing look like nearhackathon.com. Centered caps wordmark (Arial 700) over the rebalance demo on graph paper with corner brackets; a ticker of the safety promises (static under reduced motion); a blue "At a glance" band with a dot-matrix `$30` minimum (`app/_landing/pixel-text.tsx`), the preset weight table and four fee/session facts; "NN / label" section heads with a blue second line; step cells numbered 01-04 (the rail is gone); an ink band with the guard's permission table (claims checked against `RebalanceGuard.sol`: output to `msg.sender`, `setLimits` per wallet); a two-column FAQ. Body text on the landing is now IBM Plex Mono; Instrument Serif is no longer loaded, so "Stay steady" is now blue mono text (user decision 2026-12-03: keep mono; replaces the earlier serif-italic decision). A light/dark toggle (`app/_components/theme-toggle.tsx`) sits in the landing header and the app top bar: it stores `theme` in localStorage, an inline script in `app/layout.tsx` sets `data-theme` on `<html>` before paint, and `app/globals.css` follows the system only when no choice is stored. Checked in Chromium: toggle, persistence across `/` and `/start`, aria-pressed. If a build fails on `.next/**/* 2.*` files, those are iCloud conflict copies of build output: delete them (or `.next/dev`). Band colours are fixed in dark mode. Checked on `next dev` at 1440 and 390 px and in dark mode; 285 tests, lint and build pass. The live-proof row shows only where the DB has a rebalance (production).

### Landing unslop polish (2026-12-03, deployed with `19cf002`)

Polish pass (unslop skill, light slop): headings 800 → 600 and buttons/h3 700 → 600 (hierarchy from size), trailing periods dropped from headlines, "Questions, answered." → "Questions", the demo gap column reads "0.0 pts" instead of "+0.0" (`gapText` in `app/_landing/demo.ts`, tested), landing spacing on a 4px grid, the live-proof row on a hairline border, and step vignettes 1–2 show a faint resting state instead of empty boxes. The serif italic "Stay steady" stays (user decision 2026-12-03). Checked on `next dev` at 1440 and 390 px: no overflow, no console errors. A stale `next dev` from 2 Dec on port 3123 serves an old landing with a broken CSS chunk; it was left running.

### Landing critique, second pass (2026-12-03, deployed with `821e019`)

Re-critique scored 26/36 (from 24/36). Fixed:
- Funding: step 2 and the cost FAQ show 19 CELO as "about $1.20" (the same estimate as `app/deposit/page.tsx`; both are hard-coded, update together if CELO moves). The cost FAQ is a three-line list. A new FAQ covers where to get USDT and CELO on Celo.
- Risk (user decision 2026-12-03): the landing says Steadyfolio is experimental and unaudited, so start small (new FAQ "Is it safe?", CTA band and `/start`). The repo records no audit; remove these lines if one is ever done.
- Demo: a "Simulation" tag, a legend for the shaded band (including "the agent brings all four back to target"), the gap column hidden while on target, a readable disabled button, 44px preset buttons, and on phones a status box tall enough for the longest status so the slider never moves mid-drag. "How the agent decides" now points to `#demo`.
- Live proof is a bordered "Live on Celo mainnet" row right under the CTA.
- `/start`: platform-neutral "Create wallet with your passkey", the blue banner replaced by a plain note (`.banner` and `--banner` removed), and onboarding h1 and lead use the landing's Schibsted Grotesk scale (`.onb .page > h1.h`).
- The rail's USDT minimum comes from `RULES.minPortfolioUsd`; in dark mode the closing CTA band uses `--surface` with a blue button instead of a cream slab.

### Landing critique fixes (2026-12-03, deployed with `821e019`)

Impeccable critique of `/` scored 24/36 (#7 n/a; archive `.impeccable/critique/`, git-ignored). Fixed:
- "How it works" now uses the app's own step titles and order (`app/_components/steps.ts`, shared with the onboarding rail): create wallet, deposit (USDT "on the Celo network"), choose a portfolio, grant access. The drift rule moved into the section intro.
- `/start` says "About 19 CELO" from `ONBOARDING_CELO` (was "About 20") and its h1 is "Create your passkey wallet", no longer a second hero.
- FAQ adds "What does it cost?" (≈17 CELO setup, ≈1 cent USDT relay fee per rebalance, Uniswap pool fee, 0.3% on the gold pool) and "What if I lose my phone?" (synced passkey).
- Live proof under the hero (`app/_landing/live-proof.tsx`): count of confirmed rebalance batches across all wallets and a Celoscan link to the newest, from `repo.lastRebalance()`. `'use cache'` + `cacheLife("minutes")`, so `/` stays prerendered and refreshes every minute; hidden when the DB is unreachable (local builds have no `DATABASE_URL`) or there is no trade yet. Never shows a wallet address, though the tx page on Celoscan does.
- Demo: narration sits under the demo header (always above the fold on desktop), the chip is gone, the button reads "Playing the example" (dashed, not greyed) during autoplay and "Nothing to rebalance" when the drift is in band; autoplay starts after 1.5 s.
- `--usdt` colour token (dark: `#8c9283`); USDT was invisible on the dark card.
- Below 980px the agent card sits above the guard with a "can only call" label.
- Kickers removed, `text-wrap` balance/pretty, 44px nav/footer link targets, trust bullets aligned to the first line, CTA-band focus ring in the page colour.
- Not added: "Can I withdraw without your site?" — the repo does not establish a way, and passkeys are bound to the hostname. Steadyfolio's own fee (if any) is not stated anywhere; the cost FAQ does not mention it.

### Dashboard audit fixes (2026-12-03, `bc0265b`..`d5c83db`, deployed to production)

Impeccable audit scored 16/20 (archive `.impeccable/audit/`, git-ignored). Fixed: sub-cent fees read "under $0.01" (`feeText` in `lib/notify/messages.ts`, also in trade notices); each owner-action part keeps a visually hidden `role="status"` region mounted; PasskeySheet takes focus while open and returns it to its trigger (remembered on `focusin`, because the trigger is disabled in the same render and Chrome drops its focus first); address/amount errors use `aria-describedby`/`aria-invalid`; the Agent card's Renew button is phone-only (`.phone-only`); `.fine` replaces inline 12 px sizes; `--display` holds the Arial stack; `.lnk` is a text underline; STOPPED chip is neutral; polling skips hidden tabs. Checked on a local production build with mocked APIs at 1440/390 px (running, due, paused, stopped): no overflow, no console errors, detector 0 findings except the known stopped-desktop column-height warning. A local build without `NEXT_PUBLIC_ATTRIBUTION_CODE` refuses owner batches before the passkey sheet opens. 283 Vitest tests passed, lint clean, build passed.

## Status by plan task

Plan checkboxes are not ticked; this table and `git log` are the source of truth.

| Task | State | Notes |
|---|---|---|
| 1 Setup / enrollment | done (code) | Loops entry not created yet: agent wallet chosen, still needs the project’s ERC-8004 id, named user, contacts and X handles (user action). |
| 2.1 Altana spike | done | `docs/verification-results.md` §2.1, `scripts/verify/altana.mts`. Grant to an external key works; owner/session executes tagged; grant/revoke txs untagged; agent fees switched to USDT (CELO fee path fails); ~8.45 CELO KeyStore fee per wallet and per session grant. Team spike wallet `0x9cd5dc7Fe50d73AB568D18d9F0a16bCf1306a4D7` (headless passkey in `.env.spike.local`, back it up). Prompt count still to measure in the browser. |
| 2.2 Pools / 2.3 CELO fork | done | `docs/verification-results.md`. Decision: 3 assets; CELO fork transfers don't work in forge, so CELO paths are checked live (3.6). |
| 2.4 Organizer / exchange questions | partial | Exchange support needs confirmation in the pilot users’ withdrawal screens. The organizer questions were dropped (see Decisions). |
| 3.1–3.5 Guard contract | done | `contracts/src/RebalanceGuard.sol`, tests pass. |
| 3.6 Oracle prep, deploy, live checks | **done** | Guard `0x78316fE341703DFCE5028Bb58fE02903AeB80116` (verified). Guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150`, key in the user's `.env.local` (`GUARDIAN_KEY`). All live checks passed and were tagged: gold buy, the 7.1 sell-buy batch, CELO sell and both negative checks (`docs/verification-results.md`). The Orchestrator wildcard was removed from the team session and a live session swap succeeded without it (2026-12-01, `docs/verification-results.md`). |
| 4 Rebalance logic | done | `lib/rebalance/*` incl. `planWithdrawToUsdt`. |
| 5 Chain reads | done | `lib/chain/*`. |
| 6 DB, sealed secrets, auth cookie | done | Neon/Drizzle, `lib/db/*`, `lib/crypto/sealed.ts`, `lib/auth.ts`. |
| 7 Agent tick + schedulers | done (code) | `lib/agent/tick.ts`, `app/api/tick`, `.github/workflows/tick.yml`. Production is called every 15 min by a cron-job.org job (since 2026-12-02); `tick.yml` stays in the repo without secrets as a fallback. |
| 8 APIs + client call builders | done | `app/api/*`, `lib/altana/client.ts`. `POST /api/session-key` also returns `guard` and `maxNotionalPerDayUsdt` (decimal string, USDT raw) for the onboarding batch. |
| 9 Notifications + team alerts | done | `lib/notify/messages.ts`, `lib/notify/alert.ts` (Telegram; logs to stderr if env missing). Manual check in preview pending. |
| 10 UI | main screens implemented | Onboarding, dashboard, owner actions (`app/dashboard/actions.tsx`), `POST /api/withdraw-plan`, `session_keys.public_key` (migration 0002). Checked locally at 390/1440 px; nothing run on mainnet yet (needs 3.6 + DB + user). Public-key revoke worked in the headless spike. Dashboard shows non-trade notices (`20997d0`). Deposit shows an address QR on desktop (`uqr`, decoded back to the address in a screenshot check). |
| 11.1 ERC-8004 | **done** | Agent **#10196**, owner `0x64ad…ae78`, URI `https://steadyfolio.vercel.app/agent-registration.json`, tx `0xd4825eee…d365` (block 84,210,835, tagged `celo_400e6a5862d6`, 161,791 gas). `AGENT_ID=10196` set on Vercel Production. |
| 11.2 README / submission | entry created 2026-12-02 | README updated with measured fees, untagged exceptions, scheduler and first traction (`61d6a0c`). Loops entry created (project `1605be48-815c-560d-8eb1-e6980a23d8a3`), Altana 1st + 2nd bounties, agent wallet set. Updated 2026-12-03 (user OK): tagline, description (guard v2, 4 assets), Named user, Altana track details (grant, narrow and v1 revoke tx). Onboarding screenshot (`/start`, 1440 px, fresh state) uploaded 2026-12-03. Walkthrough video added 2026-12-04 (user OK): https://www.youtube.com/watch?v=NEObALUN-gQ (2:13, unlisted, music only); `project fields` now reports nothing missing. Updated 2026-12-05 (user OK): pitch now says USDT, gold, BTC and ETH; Named user lists independent wallet `0x37aa6fbcca1b8d91c7bc8d84457be9cda8788f95` (funded itself via Relay on 2026-12-03, Growth, 4 tagged rebalances by 2026-12-04; the app collects no name, so the wallet is the identity) and the builder's own `0x45a0…a686`. Public X post added 2026-12-05 (user OK): https://x.com/YMongne573/status/2129062567029191148 (4-post pilot-user thread). `firstTaggedTx` = the ERC-8004 registration tx `0xd4825eee…d365` (pasted by the user 2026-12-03). Description source: README. |
| 12 Pilot | not started | User-led. |
| 13 Post-MVP | not started | Only after 12 has real users. |

Checked at `9bf6b5c` on 2026-11-29 (also the remote main tip at review time). Next.js production build passed. Vitest passed all 177 tests with the public Celo RPC and deployed guard configured. ESLint reported one unused import (`ne` in `lib/db/repo.ts`) and zero errors. Forge build passed. Forge tests passed on retry (52 passed, 2 CELO sell-path tests skipped). The first run hit a transient RPC “block is out of range” in fork setup.

After the batch and encrypted session changes, the production build passed, all 181 Vitest tests passed with the mainnet reads enabled, lint had zero errors and the existing unused import warning, and Forge passed 52 tests with 2 skipped.

Loops read-only lookup returned `exists: false` and `firstTaggedTx: null`. At Celo block 84,055,654 the spike wallet held 3.116521 CELO and 0.860698 USDT. Its guard limits were zero.

## Preview check (2026-11-30)

- Project `hms1499s-projects/steadyfolio`, Node 24. [Protected preview](https://steadyfolio-e9ncw0qx7-hms1499s-projects.vercel.app), application revision `2b6a3f2`. Vercel reported Preview / Ready. The first build was automatically targeted to Production and canceled while building.
- The Preview environment has `AGENT_PAUSED=true` (value verified), Celo RPC, guard address, attribution codes and dedicated session, cookie and tick secrets. The local preview credentials are stored in the ignored, owner-readable `.vercel/preview-secrets.local`. Deploy from a clean export of tracked application files to exclude all local wallet keys and dotenv files.
- The database is now managed directly in Neon Console under `devhuy/Steadyfolio` (project `red-hall-28182598`). The dedicated [steadyfolio-preview branch](https://console.neon.tech/app/projects/red-hall-28182598/branches/br-noisy-hill-ayecnbln/) uses `neondb`, with auto-deletion disabled. It was created schema-only and started with zero migration records and no application tables. Migrations 0000–0002 were applied through its direct endpoint. Their hashes and timestamps, five tables, two partial unique indexes and the public key column were verified through its pooled endpoint.
- The previous Marketplace database had zero rows across all five application tables before cutover. Its Preview integration was disconnected and the resource retained. Vercel now stores the new pooled URL as a Preview-only secret. Obtain new migration credentials from the linked Neon Console branch.
- On the new deployment, team-wallet holdings returned HTTP 200 with 2.757082 USDT, 0.000030 XAUt0 and 2.847772868454309663 CELO. Tick returned HTTP 401 without a bearer token and HTTP 200 with `[]` when authenticated with the pause flag set. The new branch recorded one additional sequential scan of session_keys, consistent with paused tick cleanup. It had zero portfolios and zero trades afterward.
- Local checks: Next.js build passed, 181 Vitest tests passed, ESLint reported the existing unused import warning, Forge build passed and Forge tests passed (52 passed, 2 skipped).

## Hardening deployed to Preview (2026-11-30)

- Applied `0003_rebalance_attempts` and `0004_tick_check_time` on branch `br-noisy-hill-ayecnbln` before building revision `2b6a3f2`. A deployment-specific build command checked the Preview environment, pause flag, expected Neon endpoint and journal before invoking Drizzle over the direct connection. Afterward it verified all five journal hashes and timestamps and the types of the four new columns through the pooled URL.
- On the Ready deployment the team-wallet holdings endpoint returned HTTP 200: 2.757082 USDT, 0.000030 XAUt0 and 2.847772868454309663 CELO. The tick returned 401 without a token and 200 with `[]` when authenticated. Its runtime log recorded `paused=true`, `completed=true`, zero portfolios started, 180 ms of DB work, and zero RPC and relay time.
- The agent persists ordered pending legs before sending. It asks Altana for an immediate submission ID, saves available identifiers, and verifies each receipt against the guard, wallet and ordered token pairs and input amounts. Successful settlement commits every leg, the cooldown and the notification in one transaction. Repeated confirmations have no additional effect.
- If the relay accepted a request but its response was lost, the batch remains pending and blocks further sends for the wallet, including from a replacement portfolio. Active ticks reconcile by Celo transaction hash or relay calls ID. After 15 minutes unresolved attempts generate a team alert (stderr until Telegram is configured). For an attempt without an identifier, use its wallet, creation time and ordered legs to investigate guard events and the relay. If the exact transaction is independently established for a modern attempt, attach its hash to its pending legs for the next reconciliation. Legacy rows without reliable grouping need manual review. Age alone is insufficient evidence of failure.
- Onboarding and renewal verify the grant on-chain before entering a wallet-serialized Postgres transaction. The Neon HTTP client still handles ordinary reads and writes. Interactive transactions use a per-invocation Neon WebSocket pool. A paused authenticated tick expires session secrets and collects abandoned pending sessions.
- The `agent_tick` structured log contains eligible and started counts, skipped count, portfolio IDs deferred by the time budget, maximum start delay among started portfolios, wall time and cumulative DB/RPC/relay operation durations. Concurrent operations overlap. Use pilot measurements before changing indexes or scheduling.
- Next.js build, ESLint and Drizzle migration checks passed. Vitest passed 190 tests, including worker interruption after relay acceptance, duplicate reconciliation, stale leases and activation rollback. Forge build passed and Forge tests reported 52 passed and 2 skipped. Read-only reconciliation of the existing team-wallet sell/buy receipt reproduced both ordered outputs and the 0.011582 USDT fee.

## Recoverable onboarding (Preview, 2026-11-30)

- New initial setups retain the selected preset, guard and exact notional in the pending session row. The browser receives a wallet-scoped, signed HttpOnly recovery cookie. Returning through the landing page bypasses the initial deposit gate and checks outstanding permissions. Recovery is available in the browser that started the new flow. Earlier rows and other devices have no recovery cookie.
- Each read pins the allowances, guard limits, account key, spend caps, call permissions, checkers and KeyStore registration to one Celo block. An explicit continue only signs outstanding steps. Removal first closes activation, then revokes a present session and clears nonzero allowances. The server verifies clearance before marking the attempt revoked and deleting its secret. The paused tick can clear expired pending secrets while retaining public details for allowance removal.
- The browser records an operation when a WebAuthn assertion is produced. A rejected passkey prompt can be retried. A signed operation with an unknown submission outcome blocks further signatures pending chain confirmation or a proven relay failure. An unresolved signature with no relay ID requires manual transaction reconciliation. The recovery cookie also handles a lost activation response.
- Both activation paths enforce the exact session policy (guard swap only). The SDK adds an Orchestrator any-selector entry to every grant; `readGrant` reports it as `wildcard`, onboarding, renewal and recovery remove it with a tagged owner `setCanExecute(..., false)` (one extra passkey prompt), and activate answers a retryable 409 `session not narrowed on-chain` while the RPC lags. Any other extra permission is still a mismatch.
- Local checks passed: Next.js production build, ESLint, Drizzle migration check, 207 Vitest tests and 52 Forge tests (2 CELO fork cases skipped).
- The [protected onboarding Preview](https://steadyfolio-bol5u6fdw-hms1499s-projects.vercel.app) is Ready at revision `e27b972`. Its build verified `AGENT_PAUSED=true` and the Neon Preview endpoint for branch `br-noisy-hill-ayecnbln`, applied `0005_recover_onboarding` over the direct connection, then checked all six migration hashes and timestamps and the nullable JSONB column `session_keys.setup` over the pooled connection before building the app.
- On this deployment, the approval screen returned 200. Recovery without a setup cookie returned 200 with status `none`. Closing an unknown setup and activating an unknown session both returned 404 as expected. The earlier local browser check used fixtures. The remaining end-to-end check is a user-approved passkey session on Celo, using the same Preview URL and browser to return after cancelling the grant.

### Unfunded passkey rehearsal (2026-11-30)

- Tested the onboarding screens from revision `e27b972` in Chromium with a virtual WebAuthn authenticator. The isolated copy replaced the wallet transaction transport and used fixture API/chain responses. The deposit button stayed disabled at zero balance. All three scenarios used simulated funds, cancelled the first grant prompt after the guard approvals, closed the tab and reopened the app with the same test credential and browser storage.
- Resume created one pending session and collected one approval signature in total. Continuing collected the grant signature and activated once under the exact-policy fixture. Choosing removal instead collected one batch signature for three zero allowances and never activated. With the Orchestrator mismatch fixture, the app blocked activation and removed the session before clearing the three allowances.
- The 29 focused API, chain-policy and recovery tests passed. A separate read of the team wallet on Celo returned three nonzero allowances, matching guard limits and a session-policy mismatch. The protected Preview recovery endpoint returned HTTP 200 with status `none` for a request without a setup cookie. This rehearsal used no mainnet transactions. Live passkey confirmations, relay acceptance and registration fees on a fresh wallet remain untested by this run.

### Wildcard removal checks without funds (2026-12-01)

- Mainnet, read-only: with the wildcard already gone, the removal call still quotes and an `eth_call` from the wallet does not revert, so renewals can always send it (`docs/verification-results.md`).
- Real Preview `8zs5r4y3r` in Playwright with a virtual authenticator (browser access via a short-lived development OIDC header scoped to the Preview origin; `vercel env run` in CLI 63.1.0 mis-parses arguments, and `vercel env pull` must never target `.env.local`, which holds wallet keys): wallet creation took one passkey creation and no assertion and produced counterfactual wallet `0x3c6A3Bc13487EB25D23a20d51B8e1B9E3bBcB46E` (unfunded; its passkey is bound to that deployment hostname and was not exported). The deposit screen showed the address and 0 USDT / 0 CELO from Celo with Continue disabled. A direct `POST /api/session-key` returned 400 `below_minimum`.
- Local rehearsal on an isolated copy (fake Altana client that still signs every step through the virtual authenticator; mocked APIs): a fresh setup took three assertions in the order approve×3+setLimits → grant (guard only) → `setCanExecute` self-call, then activated once. Cancelling the narrowing prompt left the wildcard and no activation; after a reload only the narrowing step was signed. When the RPC still showed the wildcard after narrowing, the flow waited and later activated with no extra prompt. Script: scratch only, not committed.
- Grant-step UX pass (2026-12-01, local): the approve screen states up to 3 passkey confirmations, keeps the Orchestrator detail under "Technical details", re-checks every 5 s while a signed step is landing and then activates by itself when nothing is left to sign, and shows plain messages for a cancelled passkey prompt and `below_minimum`. The rehearsal (4 scenarios incl. a long RPC lag) passed; deployed to production with `fcac122`.
- Still untested: the funded mainnet onboarding (needs ≥30 USDT and ≥19 CELO in a fresh wallet). Before a pilot, pick the production domain once: passkeys are bound to the hostname.

## Production (2026-12-01)

- `https://steadyfolio.vercel.app` (free Vercel domain, public) serves revision `30c068e` from a clean export; its `/agent-registration.json` lists agent #10196 and the PNG brand mark (an alias can serve the previous deployment for a few seconds after `Aliased`). Revision `fcac122` (deployed 2026-12-01) brought: landing at `/`, onboarding at `/start`, `/landing` 308 → `/`, deposit QR, grant-step UX, shared `--gutter` = the landing edge). All pages returned 200, tick 401 without a token and `[]` with it; Playwright measured the logo, step rail and landing edge at x72 (1440 px) and x20 (390 px) with no horizontal scroll. Pages, `agent-registration.json`, holdings and recovery returned 200; the approve page serves the new copy; tick returned 401 without a token.
- Production env: `CELO_RPC_URL`, `GUARD_ADDRESS`, both attribution codes and `AGENT_PAUSED=true` copied or set; new production-only `AUTH_SECRET`, `SESSION_ENC_KEY`, `TICK_SECRET` (backup in ignored `.vercel/production-secrets.local`). CLI 63 stores every variable as Secret, so values cannot be read back.
- Production shares the Neon branch `steadyfolio-preview` with Preview (user decision). The first `DATABASE_URL` held a pasted command (tick 500); after the user replaced it with the pooled URL, production was redeployed (`steadyfolio-f3laf0ckf`, same revision). Tick returned 401 without a token and `[]` with it; the log recorded `paused=true`, `completed=true`, 740 ms of DB work.

## Two-prompt setup (2026-12-02, deployed to production at `ce7e90a`)

User feedback: too many passkey prompts. Setup now grants first, then ONE tagged owner batch (`buildSetupCalls`: clear guard v1 approvals if any, approve missing tokens, setLimits, remove the Orchestrator wildcard). Prompts: new user 4 → 3 (create + 2), renewal 3 → 2, Move 5 → 3 (revoke on v1, then grant + batch; the batch clears v1 approvals, read as `v1ApprovedTokens` in `readSetupState`). `resumeSetup` deps are now `grant` / `configure` / `activate`; old localStorage markers `approve`/`narrow` are still recognized. The Stop flow is unchanged (revoke + clear). Deployed from a clean export (`steadyfolio-3h5uecod4`): pages and registration 200, recovery 200, tick 401 without a token and `[]` with it (portfolio in cooldown), the approve bundle serves the two-prompt copy. Not yet exercised with a real passkey: the next renewal or new user is the first live run. Not chosen: skipping the v1 revoke on Move (loses the demo's revoke tx) and hand-encoding the grant into the owner batch (bypasses SDK internals).

## Guard v2: BTC and ETH in every preset (2026-12-02, committed, not deployed)

- Spec `docs/superpowers/specs/2026-12-02-btc-eth-assets-design.md`, plan `docs/superpowers/plans/2026-12-02-btc-eth-assets.md`, ledger with every executor ruling in `.superpowers/sdd/2026-12-02-btc-eth-assets/progress.md` (git-ignored).
- Presets USDT/XAUt0/WBTC/WETH: Defensive 60/20/10/10, Balanced 40/25/20/15, Growth 25/25/30/20. CELO is sell-only above a kept 10 CELO. Minimum stays $30 (deposit gate counts total value), CELO gate 19.
- `contracts/script/GuardV2Config.sol` holds the v2 constructor arguments (shared by `Deploy.s.sol` and `RebalanceGuardV2.t.sol`); dry run OK, not deployed. WBTC/WETH are canonical OP-stack bridge tokens (facts in `docs/verification-results.md`).
- Legacy (v1) wallet = active session with no limits on the current guard, or targets holding a non-v2 asset. The dashboard offers only Move (stop on v1, then `/plan` → `/approve`) and Stop; Move first requires 19 CELO.
- Receipts from guard v1 still reconcile after the switch; the tick never sells more CELO than the session's CELO cap minus 1 CELO.
- **Guard v2 deployed 2026-12-02** (user OK): `0xa01083B339638006178696C7318ef9E540E2b5D1`, verified, tx `0xc110939c…d4ba`, 0.71 CELO from `0x64ad…ae78` (details in `docs/verification-results.md`). - **Switched 2026-12-02** (user OK): `GUARD_ADDRESS` = v2 on Production and Preview (Preview still `AGENT_PAUSED=true`); production deployed from a clean export of `07ec6b4` (`steadyfolio-f0rci03ff`). Before the switch the builder wallet had only the settled first-allocation batch on v1 (getLogs since block 84,233,000). Checks: pages and registration 200, tick 401 without a token, holdings list all five tokens, an authenticated tick returned `skipped/guard_limits` for portfolio `34fd99f1…` (legacy, as designed). TWAP vs CoinGecko at switch: WBTC +0.28%, WETH +0.15%, XAUt0 +0.83%, CELO +0.25%. The user deposited 10 USDT first (wallet 25.17 USDT, v2 value $40.95) so the wallet stays above $30 after the ~8.5 CELO grant.
- The user chose the builder wallet as the live v2 check instead of a team wallet: live WBTC/WETH buys and the CELO excess sell come from its first v2 rebalance; WBTC/WETH sells are fork-tested only until the mix drifts.
- **Builder wallet moved 2026-12-02** (txs and first v2 rebalance `0x12b7…a05f` in `docs/verification-results.md`). New portfolio `d0105644-e5ba-4b2d-9292-acf977120a1b` (Balanced).
- Loops description updated to guard v2 on 2026-12-03 (user OK). The landing already links guard v2.
- Deferred minors fixed 2026-12-02 (committed, not deployed): "10 CELO kept" copy (dashboard, deposit, withdraw-plan), `/approve` lists selling CELO above 10, dashboard WBTC/WETH disclosure, dead `capsFor` branch removed, a paused legacy wallet sees the Move line first. Still open by choice: CELO sell placed last among sells (only matters once 24 swaps/day bind) and token-unit caps vs a 20%+ price drop (same class as v1).

## MVP review fixes (2026-12-02, deployed with `2b0b741`)

From a senior review of onboarding and rebalancing (user asked to polish the MVP before pilot users):
- **Drift band = 5/25 rule** (`bandBps`, `outOfBand` in `lib/rebalance/weights.ts`, `RULES.driftRelBps`): an asset is out of band past min(5 points, 25% of its target). Defensive CELO (10%) now triggers at 2.5 points instead of 5.
- **Dashboard status comes from the agent's own planner**: `GET /api/portfolio` returns `next` (`planRebalance` reason) and `minTradeUsd` (shared `minTradeUsd()` in `lib/config.ts`, also used by the tick). Fixes the old "Off target, rebalances on its next check" shown while the planner skips `orders_too_small` forever (a ~$30 wallet with gaps under $2).
- **Renewal reminder**: `GET /api/renewal-reminder?until=<ISO>` returns an all-day .ics 3 days before expiry (`lib/notify/calendar.ts`); linked from the dashboard Access card. The agent stops silently after 30 days otherwise.
- Copy: deposit heading asks for USDT and CELO, "at least 19 CELO" matches the gate; `/start` says the passkey is the only key and should live in a synced password manager.
- Not done (from the same review): USDT-only deposit with an owner USDT→CELO swap (needs a spike: when is the wallet's KeyStore fee charged?), preset before wallet creation, 3→2 passkey prompts, immediate allocation of new deposits, independent price sanity check.
- BTC/ETH (user question): WBTC `0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d` / USDT 0.3% pool `0x57332c21…1E4` (~$70k USDT + 2.22 WBTC, observation cardinality 3600) and WETH `0xD221812de1BD094f35587EE8E174B07B6167D9Af` / USDT 0.01% pool `0xF55791Af…900c` (~$45k USDT + 66 WETH, cardinality 3600) exist on Celo (read 2026-12-02). The guard's hop allowlist is fixed in its constructor, so adding them needs a new guard deploy and every user re-approving: post-hackathon.

## Planner fixes and first-rebalance preview (2026-12-02, deployed with `2b0b741`)

A multi-day simulation of the real planner showed small wallets stranded off target: under the daily cap
(50% of the portfolio) every order was scaled down, leaving several sub-$2 remainders (`orders_too_small`
forever: $50 Balanced stuck at 45.8% USDT), and the $30 minimum, checked on every tick, stopped a $30
deposit at 50% USDT once pool fees pulled it under $30. Fixes:
- `1dcdc9f` planner: the cap goes to sells, then buys; orders that fit are filled in full, largest first, and only
  the largest one that did not fit is partial. `RULES.runningMinUsd = 20`: a portfolio that has traded keeps
  running down to $20 (`portfolioFloorUsd`); $30 stays the entry minimum.
- `bd934be` dashboard status and session renewal (no preset, portfolio already traded) use the same floor.
- `d07be6b` `/plan` shows "Your first rebalance" for the chosen preset: `lib/rebalance/preview.ts` runs
  `planRebalance` day by day on the wallet after setup (`GRANT_FEE_CELO` 8.5 paid, 10 CELO kept), prices held
  still, no fee deduction. `/api/holdings` returns `minTradeUsd` so the preview matches the tick.
Tests: `tests/rebalance/plan.test.ts` "small wallets reach their target" ($30/$50/$100 x 3 presets, 0.3% fees).

## Next step

Session ended 2026-12-01 with everything committed. Production `https://steadyfolio.vercel.app` runs `047d4fa` with **`AGENT_PAUSED=false`** (Preview stays `true`). Nothing calls the tick automatically yet: the GitHub scheduler has no secrets. Agent #10196 is registered; Telegram team alerts are configured. Deadline: Mon 7 Dec 2026 09:00 GMT.

1. **Scheduler: done 2026-12-02.** The user set up a cron-job.org job (`steadyfolio tick`, `POST https://steadyfolio.vercel.app/api/tick` every 15 min, `Authorization: Bearer <TICK_SECRET>`, failure emails on). Test run: 200 in 822 ms; production log `agent_tick` `completed:true`, eligible 1, skipped 1, 586 ms. Watch the first scheduled runs in the job history.
2. **User checks the new dashboard** on the onboarded browser (status sentence, grouped activity, phone tabs); re-run `/impeccable critique` afterwards if wanted.
3. **Loops entry (11.2): created 2026-12-02** after the user approved the exact draft. Still to add with `project update` (draft without `--confirm` first): `--videoUrl`, `--screenshot`, Named user once independent users onboard (currently states the builder's own wallet), revoke tx hash. User should press Find it on https://www.loops.house/agents-open-for-business/playground/submit; then run `loops evaluate --sponsor altana`.
4. Pilot (Task 12): independent users onboard themselves; the team never funds their wallets.
5. Stop flow (revoke) is still untested live: it costs a new ~8.5 CELO grant to resume, so test it at the end or on a separate wallet.

Permissions note: the auto-mode classifier blocked `vercel deploy --prod` once and the authenticated production tick `curl`; the user ran them with `!`.

Spike wallet drained (user decision 2026-12-01, untagged by request): owner execute moved 2.847772868454309663 CELO, 0.000346 XAUt0 and 1.543324 USDT to the user's EOA `0x2b33cb68c4d826a4fc36264bcdb46081c99f4f57`, tx `0x810371ce…4f85e9`, fee 0.005888 USDT. The spike wallet keeps 0.044112 USDT; its guard session can no longer trade. The agent EOA `0x64ad…ae78` was not touched (6.61 CELO, 0.17 USDC).

Funded onboarding on production done (2026-12-01) by the user with passkey wallet `0x45a0b495e0b8904C54caB9Ea4bfad551513eA686` (EIP-7702 delegated). Read-only check at block 84,232,729: 30.893983 USDT, 8.0969 CELO, 0 XAUt0; max guard allowance on all three tokens; guard limits set ($16.18/day, 24 swaps). Keys: the passkey super-admin and one session (keyType 2, expiry 2026-12-31) whose only call permission is guard `rebalanceSwap` (`0xaaab53c2`), no Orchestrator wildcard, daily caps 17.792714 USDT / 0.004877 XAUt0 / 301.08 CELO. Txs: approvals+limits `0x8df256a0…2297` tagged, SDK grant `0xc98fa4cb…74c7` untagged (expected), narrowing `0xb0942bd7…1afc` tagged. `POST /api/session-key/activate` returned 200. During approve one `GET /api/session-key/recovery` returned 503 and stopped the flow before the grant prompt; the same read from a script hit forno `block is out of range` (latest block from one node, `eth_call` at it on a lagging node). Fixed in `5cb1894` (`atLatestBlock` retries pinned reads once after 1 s; recovery logs the cause), deployed to production as `steadyfolio-eqccqh1iu`: pages 200, recovery 200, holdings 200, tick 401 without a token, still `AGENT_PAUSED=true`. A second `POST /api/session-key` arrived ~2.5 min after activation; origin unknown.

First allocation (2026-12-01, user-approved): `AGENT_PAUSED=false` on Production only (Preview stays `true`), production redeployed by the user from a clean export, one authenticated tick returned `pending / awaiting_receipt` for portfolio `34fd99f1-bdae-4393-b2a3-6cbfa09d04e4`. Guard batch tx `0xf5302a2e5cfc4bba5b3b052021a8a2653edfedc6b2a1f3383867c7b98344500e` (block 84,233,420) succeeded with tags `altana` + `celo_400e6a5862d6`. Wallet after: 14.705309 USDT, 0.002263 XAUt0, 141.5478 CELO (spent the full $16.18 daily cap). The DB settles the pending legs on the next tick (reconciliation). The GitHub scheduler has no secrets yet, so nothing calls tick automatically.

The first trade settled: a third tick (more than 60 s after the send; `getPendingAttempts` only reconciles attempts older than 60 s) reconciled it and the user saw it on the dashboard. Dashboard reworked for first-time users after a design critique (`829ca53`, `ed89410`; production at `047d4fa` since 2026-12-01: pages 200, tick 401 without a token, new dashboard strings served): status sentence (`app/dashboard/summary.ts`), plain access card with Technical details, one activity row per tx, renewal notice in the last 7 days, phone bottom tabs. Checked locally at 390/1440 px with a mocked `/api/portfolio`.

Facts from this session worth keeping:
- Reads right after a write can hit a lagging RPC node: pin to the receipt block. A Vercel alias can serve the previous deployment for a few seconds after `Aliased`.
- `vercel env run` (CLI 63.1.0) mis-parses command arguments; never `vercel env pull` into `.env.local` (it holds wallet keys). Pipe secrets into `vercel env add … --sensitive --yes`; CLI 63 stores every variable as Secret.
- Deploy production from a clean `git archive` export (no dotenv files), as done for every deployment so far.

UI notes: Cache Components is on (`next.config.ts`), so client pages must not read the clock or randomness during render (lint `react-hooks/purity` and prerender both fail). Wallet + preset live in `localStorage` via `useSyncExternalStore` (`lib/altana/browser.ts`). The repo sits in an iCloud-synced Desktop folder: duplicate files like `routes.d 2.ts` appear under `.next/types` and break `tsc`; delete them (`find .next -name "* [0-9].*" -delete`).

### Altana SDK facts (read from `node_modules/@altananetwork/sdk/dist/*.d.ts`, not yet tried live)
- Browser client: `createClient({ chains: [CELO], attribution: false, agentIdentity: false })`.
  - `attribution: false` because owner batches are already tagged by `lib/altana/client.ts` (`ownerTagged`).
  - `agentIdentity: false` because the default auto-registers every new user wallet as an ERC-8004 agent in an extra, **untagged** tx.
- Create: `client.createPasskeyWallet({ name: "Steadyfolio" })` → `{ wallet: { address }, signer }` (signer is a `PasskeySigner` with a public `credential` `{kind:"webauthn", id, publicKey, rpId}`).
- Persist across reloads: store `wallet.address` + `signer.credential` (public data only) in `localStorage`; rebuild with `signerFromPasskey(credential)`. Other device: `client.recoverFromPasskey()` (one prompt).
- Owner batch: `client.execute({ wallet, signer, calls })` → `{ status: "PENDING"|"CONFIRMED"|"FAILED", transactionHash }`.
- Grant: `client.grantSession({ wallet, signer, ...buildSessionGrant({...}) })`. Pass no `feeToken`.
- Revoke: `client.revokeSession({ wallet, signer, session: <Session | Hex> })`.
- **Verified in 2.1**: `grantSession` / `revokeSession` txs carry no tag (the client's attribution never reaches them).

### Onboarding flow (10.4)

1. On a fresh setup, `POST /api/session-key {wallet, preset}` stores the intended policy and issues the recovery cookie. The initial deposit gate is 30 USDT and 19 CELO. The ongoing reserve is 1 CELO.
2. The approve screen reads `GET /api/session-key/recovery?wallet=…`. The owner signs only missing token approvals and any necessary limit update. The app reuses the pending public key to request a 30-day grant when the account and KeyStore both report it absent.
3. `POST /api/session-key/activate` requires matching on-chain permissions and guard configuration for the original setup. A mismatched grant can be revoked from the same screen.

### Known gaps to decide while building
- No sign-in for a returning user on a new device: the auth cookie only comes from activate.

### Visual design (from the private mockup, summarized here)
Cream "terminal paper" look: bg `#e9e1cd`, card `#eee7d6`, surface `#e1d7c0`, pop `#f4eddd`, line `#bdb199` (1 px rules), muted `#655d4f`, ink `#322e25`, spot blue `#005fb0`, on-spot `#fff7e9`, danger `#b53124`, notice banner `#0667dc` with dot grid, gold `#d9a441`. Asset colours: USDT = ink, gold = `#d9a441`, CELO = spot; always with a text label. Radius 0, no soft shadows or gradients; button hover = 4 px solid offset shadow. Fonts: IBM Plex Mono (body 13 px), Pixelify Sans (logo + numbers only), Arial 700 (headings). Cards have a top "terminal bar" (`>_ agent.status`). Eyebrows like `01 / Create wallet`, step code `[ 01 / 04 ]`. Phone: bottom tab nav (Overview / Activity / Withdraw / Access). Desktop: top bar, onboarding step rail on the left, two-column dashboard. Copy: plain language first, protocol terms behind "Technical details"; every onboarding step has Back.

## Decisions

- **Agent wallet = Payout wallet = `0x64ad61211c1b0b7f20b3e04b49661f30f152ae78`** (user's EOA, decided 2026-11-28). The new ERC-8004 agent is registered from it with `scripts/register-agent.mts` (tagged via `withAttribution`), so Loops' "Find it" sees a tagged tx under it. Its key stays in the user's local `.env.local` (`AGENT_OWNER_KEY`), never on Vercel. It already owns agents #9751 and #9884 from past events: the README must name the new id. Never send funds or CELO from it to user wallets.
- The team's Altana wallet (spike wallet `0x9cd5…a4D7`, created in 2.1) goes in the entry's "Altana track details" (Altana XP is credited there).
- Counting is by tag (user decision, 2026-11-28, no organizer question needed): any Celo mainnet tx carrying `celo_400e6a5862d6` counts for the entry, whichever wallet sends it, so rebalances from users' Altana wallets are the traction. Spike 2.1 confirmed the tag on relayed owner and session executes. SDK grant and revoke carried no tag.

- **Sessions stay KeyStore-registered (option A, user decision 2026-11-28)**, despite the cost measured in 2.1. Every KeyStore registration costs ~8.45 CELO (≈ $0.5, oracle-priced in USD), and the wallet must hold registration + 10% at send time. The user pays one for the wallet (first owner action) and one per session grant: onboarding, every 30-day renewal, every "Update limits".
  Done: deposit asks for ≥ 19 CELO (`ONBOARDING_CELO`), approve/renew copy states the fee.
  Open:
  - CELO deposited for a renewal counts as investable, so the agent may sell it before the user renews;
  - `quoteGrantSession` could show the exact cost;
  - grant/revoke untagged (SDK) and the CELO fee-token cap mismatch are good material for an Altana product review (5,000 XP).
  - Duplicate check (2026-12-03, all 181 issues + 198 comments of github.com/altananetwork/altana-sdk; the Telegram "SDK - Bug Report" channel was not readable from here): the Orchestrator any-selector permission and the untagged grant/revoke are already reported in issue #176 (Albashi, 2026-11-28, items 3 and 4); #162 covers relayed-tx attribution; agent-identity registration carries Altana's own `createdWith` tag (#158). Sessions needing a native cap for fees and "fee token not supported" are known and documented (#83, #86, #92). Only the Celo-specific angle may be new: a cap on the CELO ERC-20 address `0x471E…` (the same asset as native CELO) is not honored as the native fee cap. Measured on 2026-11-28 before #92's fee-token selection changes; retest on SDK 1.2.0 before reporting (another grant, ~8.45 CELO, needs user OK).
- **Scheduler = cron-job.org only (user decision 2026-12-02)**, instead of GitHub Actions: more punctual, no repo secrets. Limits from its FAQ: it closes the connection after 30 s and reads at most 64 KB of the response; it disables a job after more than 25 failures in a row. A tick longer than 30 s shows as failed there; check `agent_tick` `completed` in the Vercel logs (the route ignores `req.signal`, so the function should keep running; not yet observed). `.github/workflows/tick.yml` is kept unconfigured as a fallback (add `APP_URL` + `TICK_SECRET` secrets to enable).

## Blockers needing the user
- 2.4 exchange check (organizer question on agent wallet dropped, see Decisions); Loops entry fields.

## Env vars
See `.env.example` (all names, comments). Server-only secrets never go to the browser; `NEXT_PUBLIC_ATTRIBUTION_CODE` is the only public one so far.
