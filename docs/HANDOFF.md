# Handoff

Living status file so any agent (any vendor) can pick up where the last one stopped.
**Update it before you stop**: move finished items, rewrite "Next step", add what you learned that the code does not show.

Last updated: 2026-11-29, after wiring the Task 3.6 and 7.1 live checks.

## Status by plan task

Plan checkboxes are not ticked; this table and `git log` are the source of truth.

| Task | State | Notes |
|---|---|---|
| 1 Setup / enrollment | done (code) | Loops entry not created yet: agent wallet chosen, still needs the project’s ERC-8004 id, named user, contacts and X handles (user action). |
| 2.1 Altana spike | done | `docs/verification-results.md` §2.1, `scripts/verify/altana.mts`. Grant to an external key works; owner/session executes tagged; grant/revoke txs untagged; agent fees switched to USDT (CELO fee path fails); ~8.45 CELO KeyStore fee per wallet and per session grant. Team spike wallet `0x9cd5dc7Fe50d73AB568D18d9F0a16bCf1306a4D7` (headless passkey in `.env.spike.local`, back it up). Prompt count still to measure in the browser. |
| 2.2 Pools / 2.3 CELO fork | done | `docs/verification-results.md`. Decision: 3 assets; CELO fork transfers don't work in forge, so CELO paths are checked live (3.6). |
| 2.4 Organizer / exchange questions | partial | Exchange support needs confirmation in the pilot users’ withdrawal screens. The organizer questions were dropped (see Decisions). |
| 3.1–3.5 Guard contract | done | `contracts/src/RebalanceGuard.sol`, tests pass. |
| 3.6 Oracle prep, deploy, live checks | **deployed + verified**, live checks next | Guard `0x78316fE341703DFCE5028Bb58fE02903AeB80116` (verified). Guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150`, key in the user's `.env.local` (`GUARDIAN_KEY`). Oracle prep skipped (cardinality 1800/2000 ≥ plan's 150). Owner setup confirmed at block 84,056,756. Grant confirmed. The user accepted keeping the Orchestrator wildcard for this team wallet’s 3.6 checks. Negative checks passed. First guard gold buy confirmed and tagged. Session spend includes the swap input and actual relay fee. CELO checks remain. |
| 4 Rebalance logic | done | `lib/rebalance/*` incl. `planWithdrawToUsdt`. |
| 5 Chain reads | done | `lib/chain/*`. |
| 6 DB, sealed secrets, auth cookie | done | Neon/Drizzle, `lib/db/*`, `lib/crypto/sealed.ts`, `lib/auth.ts`. |
| 7 Agent tick + schedulers | done (code) | `lib/agent/tick.ts`, `app/api/tick`, `.github/workflows/tick.yml`. Not deployed to Vercel yet; cron-job.org job not created. |
| 8 APIs + client call builders | done | `app/api/*`, `lib/altana/client.ts`. `POST /api/session-key` also returns `guard` and `maxNotionalPerDayUsdt` (decimal string, USDT raw) for the onboarding batch. |
| 9 Notifications + team alerts | done | `lib/notify/messages.ts`, `lib/notify/alert.ts` (Telegram; logs to stderr if env missing). Manual check in preview pending. |
| 10 UI | main screens implemented | Onboarding, dashboard, owner actions (`app/dashboard/actions.tsx`), `POST /api/withdraw-plan`, `session_keys.public_key` (migration 0002). Checked locally at 390/1440 px; nothing run on mainnet yet (needs 3.6 + DB + user). Public-key revoke worked in the headless spike. Deposit QR and dashboard notifications remain open. |
| 11.1 ERC-8004 | route + script done, **not registered** | `app/agent-registration.json/route.ts` (reads `AGENT_ID` env). `scripts/register-agent.mts`: dry run by default, `--send` broadcasts (user runs it, after the app is deployed). Then set `AGENT_ID` on Vercel. |
| 11.2 README / submission | README drafted | `README.md` is judge-facing; guard address is present. Add app URL, agent ID and pilot evidence. Align deposit guidance (≥19 CELO), agent relay fees (USDT) and attribution exceptions (deploy, grant, revoke) with measured behavior. Loops entry not created. |
| 12 Pilot | not started | User-led. |
| 13 Post-MVP | not started | Only after 12 has real users. |

Checked at `9bf6b5c` on 2026-11-29 (also the remote main tip at review time). Next.js production build passed. Vitest passed all 177 tests with the public Celo RPC and deployed guard configured. ESLint reported one unused import (`ne` in `lib/db/repo.ts`) and zero errors. Forge build passed. Forge tests passed on retry (52 passed, 2 CELO sell-path tests skipped). The first run hit a transient RPC “block is out of range” in fork setup.

After the batch and encrypted session changes, the production build passed, all 181 Vitest tests passed with the mainnet reads enabled, lint had zero errors and the existing unused import warning, and Forge passed 52 tests with 2 skipped.

Loops read-only lookup returned `exists: false` and `firstTaggedTx: null`. At Celo block 84,055,654 the spike wallet held 3.116521 CELO and 0.860698 USDT. Its guard limits were zero.

## Next step

1. Owner setup and the 30-day grant are confirmed. On 2026-11-29 the user chose to proceed with Task 3.6 using this team wallet’s existing session and Orchestrator permission. The outstanding scope discrepancy still applies to the pilot review. Both unsigned negative checks passed (`call_not_permitted` for `guard.setLimits` and `USDT.approve`).
   - The first guard buy landed at block 84,058,636. Verified 0.000313 XAUt0 received, 0.008431 USDT fee, correct tag and 1.158431 USDT charged to the session cap. Do not repeat this buy.
   - Await explicit approval for both remaining transactions. Proposed batch: sell exactly 310 raw XAUt0 for at least 1.117700 USDT and buy CELO with 1.08 USDT for at least 18.52 CELO, maximum relay fee 0.025924 USDT. Proposed final sell, conditional on verifying both batch events and tag: sell 18.195 CELO for at least 1.0395 USDT, maximum relay fee 0.025 USDT. No signature or broadcast at this checkpoint. At block 84,058,910 the CELO buy quote was about 61 bps below TWAP. The 50 bps sizing check correctly declined the batch. Refresh quotes after approval, keep the original floors and fee ceilings, and also enforce any stricter live slippage floor. Check the CELO reserve and verify tags, limits and wallet balances after execution.
   - `guard-batch` previews the 7.1 batch against live data. The first leg sells the gold acquired above for roughly 1.13 USDT. Its minimum proceeds must fund the second leg, a 1.08 USDT purchase of CELO. Both legs use the same 30-day session and the production order-sizing and execution code. Check the wallet and the two minimum outputs with the user. Use the printed send arguments only after approval and before the deadline. The batch verifies two ordered guard events and the tag in the same receipt. This also covers the 3.6 CELO buy.
   - `guard-swap sell-celo` completes the 3.6 CELO sell. Verify the balances, tag and remaining guard limits. Record transaction hashes and outcomes in `docs/verification-results.md`. A confirmed transaction with missing evidence requires a receipt lookup before any retry.

   The four test swaps have about 4.41 USDT combined notional against the 5 USDT daily guard limit. The 3 USDT session cap covers the two buys (2.23 USDT) and their relay fees assuming the observed fee range. Read the current counters if any earlier checks have used quota. Production keeps its 2 USD minimum trade size.
2. Prepare the Vercel preview and Neon schema while the team-wallet checks are pending. Apply all three migrations, configure the server secrets and Telegram team alert, and start with `AGENT_PAUSED=true`. Verify the holdings route and an authenticated paused tick. After the live guard receipts, use a fresh passkey wallet to test onboarding, the first allocation and the stop flow. Enable the 15-minute scheduler for pilot users after those checks.
3. `node --env-file=.env.local --import tsx scripts/register-agent.mts https://<app> --send`, then set `AGENT_ID` on Vercel.
4. Manual mainnet pass of every 10.x screen (also count passkey prompts), then the 12 pilot.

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
1. `POST /api/session-key {wallet}` → `{sessionAddress, sessionPublicKey, caps, expiry, guard, maxNotionalPerDayUsdt}` (400 `below_minimum` if investable < $30).
2. `client.execute` with `buildOnboardingCalls({ guard, tokens: ASSETS.map(a => TOKENS[a].address), maxNotionalPerDayUsdt: BigInt(...) })`; require `CONFIRMED`.
3. `client.grantSession` with `buildSessionGrant({ sessionAddress, sessionPublicKey, guard, caps: capsFromJson(caps), expiry })`.
4. `POST /api/session-key/activate {wallet, sessionAddress, preset}` (sets the auth cookie; retry a few times on 409 in case the RPC lags the grant) → `/dashboard`.
Deposit gate (10.2): poll `GET /api/holdings?wallet=` until USDT ≥ 30 and CELO ≥ 19 for initial registration. The ongoing reserve is 1 CELO.

### Known gaps to decide while building
- Dashboard activity: `/api/portfolio` returns trades but not notifications.
- No sign-in for a returning user on a new device: the auth cookie only comes from activate.
- QR code on deposit: no QR library installed; mockup's desktop shows one.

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

## Blockers needing the user
- 2.4 exchange check (organizer question on agent wallet dropped, see Decisions); Loops entry fields; Vercel project + Neon DB + env vars; Telegram bot for team alerts.
- Per-action approval for the funded team wallet’s 3.6 live checks.

## Env vars
See `.env.example` (all names, comments). Server-only secrets never go to the browser; `NEXT_PUBLIC_ATTRIBUTION_CODE` is the only public one so far.
