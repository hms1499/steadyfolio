# Demo video plan

**Why.** The Loops entry has one required field left: `videoUrl` ("Demo/walkthrough video link", no length limit
given). Deadline Mon 7 Dec 2026 09:00 GMT. User decision 2026-12-03: record it last, once the product is polished.

**Who watches.** Judges of the Altana Smart Agentic Wallets track. Each criterion is 25%: quality of execution,
clear value proposition, initial traction with tagged onchain activity, a named user with a real job done. Altana's
track details also ask for the session limits (spend cap, contract allowlist, expiry) and a revoke tx. The video
should show each of these on screen, in that order of weight, in 2:30 (user decision 2026-12-04; the rules set no
length). Waits and passkey prompts are sped up in the edit; nothing is cut that a criterion needs.

**Rules for what is on screen.**
- Celo mainnet, production `https://steadyfolio.vercel.app`, real wallets. No mock data, no local build.
- Every transaction in the video is signed by the user with their own passkey. The agent never broadcasts on
  request for the video; past rebalances are shown on Celoscan instead.
- Never on screen: terminal, `.env*`, `.vercel/*secrets*`, the Vercel dashboard, email, the Loops entry (it holds
  the team contact email), browser notifications.
- Copy follows the app: XAUt0 tracks the world gold price, not physical gold; no promise of returns.

## Story (target 2:30)

| Time | Segment | On screen | Criterion |
|---|---|---|---|
| 0:00–0:20 | 1. Problem, promise, mixes | Landing hero with the rebalance simulation, then the "At a glance" presets table and $30 minimum | Value proposition |
| 0:20–1:00 | 2. Onboarding | `/start` → passkey wallet → `/deposit` → `/plan` preset + first-rebalance preview → `/approve` (two confirmations, session limits listed). Waits at 3–4× | Execution, Altana limits |
| 1:00–1:30 | 3. The agent at work | Dashboard of `0x45a0…A686`: mix vs target, trade allowance today, Activity with real trades | Traction, named user |
| 1:30–1:50 | 4. Proof onchain | A rebalance tx on Celoscan, zoomed on the `celo_400e6a5862d6` tag; the verified guard contract | Traction (tagged), execution |
| 1:50–2:20 | 5. You stay in control | Withdraw: "You can withdraw up to $X today" + Max; Stop / Remove permissions (not confirmed); the revoke tx on Celoscan | Altana revoke, execution |
| 2:20–2:30 | 6. Close | End card: ERC-8004 agent #10196, URL, repo | — |

### Voiceover (English, ~300 words, ~130 words a minute)

1. "Portfolios drift, and handing a bot your keys is a risk. Steadyfolio is an agent that rebalances USDT, gold,
   Bitcoin and Ether inside your own Altana passkey wallet on Celo. Pick Defensive, Balanced or Growth, from 30 USDT.
   Gold is XAUt0, which tracks the world gold price, not physical gold. No returns are promised."
2. "Create a passkey wallet, add USDT and a little CELO for fees, then pick a mix and preview the first rebalance. Two
   confirmations give the agent a session key that can call only one function, the guard's rebalanceSwap, with a
   daily cap, 24 swaps a day, and a 30-day expiry."
3. "This is a live wallet on Celo mainnet. The dashboard shows the mix against its target, today's trade allowance,
   and every trade the agent made, each with its transaction."
4. "Every trade is one batch from the user's own wallet, tagged with our ERC-8021 code, celo_400e6a5862d6. The
   guard is verified on Celoscan: prices must stay near the 30-minute average, and the agent can never transfer funds
   or change its limits."
5. "You stay in control. Withdraw shows up front how much you can take out today. Stop revokes the session with one
   passkey confirmation; here is a real revoke, after which the agent stopped."
6. "Steadyfolio, ERC-8004 agent 10196. Live at steadyfolio.vercel.app."

Check each number against the live screen on the day (cap, swaps, band) and correct the line if it differs.

## Tasks

### 1. Decide the onboarding segment
- [x] 1.1 Onboarding uses sample balances (user decision 2026-12-04): `scripts/demo/onboarding.mjs` plays
  `/start` → `/deposit` → `/plan` → `/approve` on production with a sample wallet and live prices, and stops on
  "Grant access" without clicking it. It aborts every non-GET, cross-origin and unmocked API request, so nothing can
  be signed or sent. The edit cuts from "Grant access" to the real dashboard of `0x45a0…A686`, and shows the caption
  "Sample balances" over the whole segment.
  Run: `npx -y -p playwright-core@1.55.0 node scripts/demo/onboarding.mjs` (add `--manual` to click through
  yourself). Opens the installed Chrome at 1440×900; record the window with `Cmd+Shift+5`.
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
- [ ] 3.1 Rehearse each segment once without recording; time it against the table; if a segment runs long, cut words, not the criterion it shows.
- [ ] 3.2 Record each segment as its own clip (`Cmd+Shift+5`, "Record selected portion"); move the cursor slowly,
  pause 1 s on each thing the voiceover names.
- [ ] 3.3 Passkey prompts and transaction waits: record them in full; the edit speeds them up.
- [ ] 3.4 Optional, only if it fits in 2:30: 5 s of the dashboard on a phone, inside segment 3.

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
