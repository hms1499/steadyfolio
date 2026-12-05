# Dashboard owner actions: QA fixes (design)

**Intent.** A QA pass over every owner action on `/dashboard` (`app/dashboard/actions.tsx`: pause/resume, change
mix, withdraw as USDT, send a token, copy address, renew, stop, remove permissions) found no path that loses funds,
but seven defects in state handling and feedback. This spec fixes all of them without touching the guard, the
session scope or the trade path's on-chain calls.

## Findings and decisions

### F1. Expired or invalidated session: no way to stop, and the page says "Stopped"
When a session expires (`expireSessions` marks it `invalid`) or the tick marks it invalid, the portfolio stays
`active` and the guard keeps its unlimited approvals. The dashboard then:
- says *"Stopped. The agent has no access to your wallet…"* (`statusLine`, because `isRunning` is false), although
  nothing was stopped and the guard can still move tokens;
- hides "Stop for good" (`actions.tsx`: shown only when `sessionActive || status === "paused"`), so the only way to
  clear the approvals is "Grant access again" (about 8.5 CELO) followed by Stop.

**Decision.**
- `statusLine`: a live portfolio (active or paused) without an active session reads *"Access ended, so the agent is
  not trading. Grant access again to resume, or stop for good to remove the guard's permissions."* (tone `stop`).
  "Stopped." stays for revoked portfolios only.
- "Stop for good" is shown for every portfolio that is not stopped. `stopSteps` already skips the session revoke when
  there is no session, so Stop is then one passkey confirmation (clear approvals). On a legacy portfolio the
  approvals are cleared on guard v1, as today.

### F2. Double submit
`run()` only disables buttons through `busy`, which is set when a passkey prompt opens. Steps that start with an API
call (Save new mix, Pause/Resume, withdraw Review, Stop's pause step, Move) leave every button enabled while the
request runs, and each dashboard card is its own `OwnerActions` with its own state. A double click on "Yes, stop it"
runs two Stop flows (two revoke prompts, the second fails after a successful stop); a double "Save new mix" can write
two "Mix changed" notices.

**Decision.** One owner action at a time on the page: a module-level lock (`app/dashboard/exclusive.ts`) that
`run()` takes before any step and releases in `finally`; a second call while it is held is ignored. Each card also
disables its buttons while its own action runs (`pending`), so the lock is visible.

### F3. Stop's result disappears
After Stop, `reload()` marks the portfolio revoked and the agent card (`part === "agent"`) returns `null`, so its
success message, or the error when the owner cancels the second prompt, is never seen.

**Decision.** On a stopped portfolio the agent card still renders its live region and feedback (nothing else), so
"Agent stopped and access revoked…" or the error stays on screen next to the status card's Remove permissions.

### F4. A reviewed withdrawal expires silently
`/api/withdraw-plan` sets each sell's deadline 10 minutes ahead. Confirming later sends a batch the guard rejects,
after the passkey, with a generic error.

**Decision.** Before signing, `withdraw()` checks the plan: if any sell's deadline is less than 30 s away, the plan
is dropped and the form says *"This review is out of date. Review again for current prices."* No passkey prompt.
Helper `reviewExpired(deadlines, nowMs)` in `summary.ts`.

### F5. Send amount more precise than the token
`parseUnits` rounds digits beyond the token's decimals, but Review and the success message show the typed string:
`0.0000005` USDT is shown but `0.000001` is sent.

**Decision.** Input with more decimals than the token allows is invalid: Review stays disabled and the form says
*"USDT allows at most 6 decimals."* Review and the success message show `formatUnits(raw)`, the amount actually sent.
Helper `parseAmount(s, decimals): bigint | null` in `summary.ts` (null for empty, malformed, negative, exponent or
too-precise input).

### F6. Copy address
"Copied" never resets, and a failed or unavailable clipboard throws an unhandled rejection with no feedback.

**Decision.** "Copied" reverts to "Copy address" after 2 s; a failure shows *"Couldn't copy. Select the address above
and copy it by hand."* in the money card.

### F7. An in-flight tick and a mix change
Pausing is already safe: the tick's claim (`insertPendingTrades` with a claim) re-reads the portfolio under a row lock
and refuses unless it is still `active`, so a pause between planning and claiming skips the batch
(`claim_changed`). A mix change is not checked: a tick that planned on the old targets still claims and trades.

**Decision.** The claim also requires the portfolio's `preset` to equal the one the tick planned with. A mix change
before the claim skips the batch; the next tick plans on the new mix. (A change in the milliseconds between claim and
submit remains, and is accepted.)

## Out of scope
- Guard, session scope, onboarding and renewal flows (unchanged).
- Real passkey runs: Stop, Remove permissions, withdraw and send stay for the user to test on production.

## Verification
- Vitest (TDD, failing test first): `statusLine` without a session; `exclusive`; `reviewExpired`; `parseAmount`;
  the repo claim with a changed preset; the tick passes its preset.
- Playwright on a local production build with mocked `/api/portfolio` and `/api/withdraw-plan` (no wallet calls),
  1440 and 390 px, light theme:
  1. running: holding chips, Activity notices;
  2. session expired (active, `session: null`): new status copy, "Stop for good" visible, "Grant access again";
  3. double click on "Save new mix" and on "Pause agent": exactly one PATCH each;
  4. send form: `0.0000005` USDT shows the decimals error and disables Review; a valid amount reviews as formatted;
  5. withdraw: a plan whose deadline has passed is refused before any passkey with the out-of-date message;
  6. copy address: "Copied" then back to "Copy address"; a denied clipboard shows the error;
  7. no horizontal overflow, no console errors.
- `npm test`, `npm run lint`, `npm run build`.

## Tasks
1. F7: claim checks `preset` (repo, tick, tests).
2. F1: status copy and Stop card for a live portfolio without a session.
3. F2: `exclusive` lock and `pending` in `run()`.
4. F3: agent card keeps its feedback after Stop.
5. F4: `reviewExpired` before signing a withdrawal.
6. F5: `parseAmount` and formatted amounts in Send.
7. F6: copy feedback.
8. Playwright pass, HANDOFF update.
