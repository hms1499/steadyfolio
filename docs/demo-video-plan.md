# Demo video plan

**Why.** The Loops entry has one required field left: `videoUrl` ("Demo/walkthrough video link", no length limit
given). Deadline Mon 7 Dec 2026 09:00 GMT. User decision 2026-12-03: record it last, once the product is polished.

**Who watches.** Judges of the Altana Smart Agentic Wallets track. Each criterion is 25%: quality of execution,
clear value proposition, initial traction with tagged onchain activity, a named user with a real job done. Altana's
track details also ask for the session limits (spend cap, contract allowlist, expiry) and a revoke tx. The video
should show each of these on screen, in that order of weight, in about 3:30.

**Rules for what is on screen.**
- Celo mainnet, production `https://steadyfolio.vercel.app`, real wallets. No mock data, no local build.
- Every transaction in the video is signed by the user with their own passkey. The agent never broadcasts on
  request for the video; past rebalances are shown on Celoscan instead.
- Never on screen: terminal, `.env*`, `.vercel/*secrets*`, the Vercel dashboard, email, the Loops entry (it holds
  the team contact email), browser notifications.
- Copy follows the app: XAUt0 tracks the world gold price, not physical gold; no promise of returns.

## Story (target 3:30)

| Time | Segment | On screen | Criterion |
|---|---|---|---|
| 0:00–0:20 | 1. Problem and promise | Landing hero and the rebalance simulation playing | Value proposition |
| 0:20–0:45 | 2. What you pick | Landing "At a glance": presets table, $30 minimum, fees | Value proposition |
| 0:45–1:35 | 3. Onboarding | `/start` → passkey wallet → `/plan` preset + first-rebalance preview → `/deposit` → `/approve` (two confirmations, session limits listed) | Execution, Altana limits |
| 1:35–2:20 | 4. The agent at work | Dashboard of `0x45a0…A686`: mix vs target, status, trade allowance today, Activity with real trades | Traction, named user |
| 2:20–2:50 | 5. Proof onchain | A rebalance tx on Celoscan: input ends in the `celo_400e6a5862d6` tag; the guard contract, verified; the landing's permission table | Traction (tagged), execution |
| 2:50–3:20 | 6. You stay in control | Withdraw form: "You can withdraw up to $X today", Max, waiting reasons; Stop / Remove permissions (not confirmed); the revoke tx on Celoscan | Altana revoke, execution |
| 3:20–3:30 | 7. Close | ERC-8004 agent #10196, URL, repo | — |

### Voiceover (English, ~450 words; read slowly)

1. "Portfolios drift. Gold rallies, Bitcoin dips, and the split you chose is gone. Rebalancing by hand is a chore,
   and handing a bot your keys is a risk. Steadyfolio is an agent that rebalances a USDT, gold, Bitcoin and Ether
   portfolio from your own Altana passkey wallet on Celo, and it can call exactly one function."
2. "You pick one of three mixes: Defensive, Balanced or Growth. The agent keeps each asset within its band. Gold here
   is XAUt0, which tracks the world gold price, not physical gold. Start with 30 USDT. No returns are promised."
3. "Setup takes a few minutes. Create a passkey wallet, pick a mix and see the first rebalance before it happens.
   Send USDT and some CELO for fees. Then two confirmations: the first grants the agent a session key, the second
   narrows it. The session can only call RebalanceGuard's rebalanceSwap, with a daily trade cap, 24 swaps a day,
   and it expires in 30 days."
4. "This is a live wallet on Celo mainnet. The dashboard shows the mix against its target, what the agent will do
   next, and how much of today's allowance is used. Every trade the agent made is here, with its transaction."
5. "Each trade is one batch from the user's own wallet. On Celoscan, the input ends with our ERC-8021 tag,
   celo_400e6a5862d6. The guard contract is verified: swaps must stay within half a percent of the 30-minute
   average price, the output goes back to the wallet, and the agent cannot approve, transfer or change limits."
6. "Your money stays yours. Withdraw shows up front how much you can take out today and why anything has to wait.
   Stop revokes the session with one passkey confirmation. Here is a real revoke: after it, the agent on that
   session stopped."
7. "Steadyfolio is ERC-8004 agent 10196, live at steadyfolio.vercel.app. Code and contracts are open source."

Check each number against the live screen on the day (cap, swaps, band) and correct the line if it differs.

## Tasks

### 1. Decide the onboarding segment
- [ ] 1.1 Pick one (user decision):
  - **A, recommended: live onboarding of a second wallet you own.** Fund it yourself with ≥ 30 USDT and ~11 CELO
    (10 CELO stays aside for fees). Most convincing for "quality of execution", adds a tagged batch, and the money
    stays in your wallet. Costs the deposit plus a few cents of fees.
  - B: no new funds. Record `/start` → `/plan` → `/deposit` with a new passkey, then show `/approve` from the
    existing screenshot. `/approve` itself can't be reached unfunded (it sends you back to `/deposit`).
- [ ] 1.2 Decide whether segment 6 does a real small withdrawal (e.g. $1 with your passkey) or only shows the form.
  Never confirm Stop on `0x45a0…A686`: it ends the running agent and the traction.

### 2. Prepare the stage
- [ ] 2.1 Check production the same day: the dashboard of `0x45a0…A686` loads, Activity shows the latest trades,
  withdraw shows a maximum. Fix anything broken before recording, not in the edit.
- [ ] 2.2 Chrome in a clean profile: bookmarks bar hidden, no extensions, zoom 100%, window sized so the viewport is
  1440×900. One theme for the whole video (light reads better when compressed).
- [ ] 2.3 macOS: Do Not Disturb on, Dock hidden, desktop clean. Record 1920×1080 at 30 fps.
- [ ] 2.4 Open the tabs in story order: landing, `/start` (fresh session for A/B), dashboard, Celoscan rebalance tx
  `0x12b75276…a05f`, guard `0xa01083…b5D1#code`, revoke tx `0xd9cc857d…7d8e`, `/agent-registration.json`.
- [ ] 2.5 On Celoscan, find where the input data shows the tag, so segment 5 can zoom straight to it.

### 3. Record
- [ ] 3.1 Rehearse each segment once without recording; time it against the table.
- [ ] 3.2 Record each segment as its own clip (`Cmd+Shift+5`, "Record selected portion"); move the cursor slowly,
  pause 1 s on each thing the voiceover names.
- [ ] 3.3 Passkey prompts and transaction waits: record them in full; the edit speeds them up.
- [ ] 3.4 Optional, 10 s: the dashboard on a phone (real phone screen recording), to show it works on mobile.

### 4. Voiceover and edit
- [ ] 4.1 Record the voiceover per segment (quiet room, phone or Mac mic, read from the script above), or use
  burned-in captions only if a voice isn't possible.
- [ ] 4.2 Edit (iMovie or CapCut): cut dead time, speed waits 2–4×, zoom in on the tag, the session limits and the
  withdraw maximum. Add captions (judges often watch muted). End card: URL, repo, agent #10196.
- [ ] 4.3 Watch it once start to finish on a phone and once muted; check nothing private is visible (step "Rules").

### 5. Publish and submit
- [ ] 5.1 Upload to YouTube as Unlisted (or Loom). Title: "Steadyfolio: a rebalancing agent in your own passkey
  wallet on Celo". Description: URL, repo, guard address, tag.
- [ ] 5.2 Open the link in a private window to confirm it plays without login.
- [ ] 5.3 Draft `npx loopshouse@0.7.1 project update -e agents-open-for-business --videoUrl <url>` without
  `--confirm`, show the diff to the user, run with `--confirm` only after their OK.
- [ ] 5.4 Add the link to the README header and HANDOFF; commit and push on request.

Finish task 5 by Sun 6 Dec, leaving the night before the deadline as a buffer.
