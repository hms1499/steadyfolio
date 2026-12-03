# Steadyfolio

> Set your mix. Stay steady.

Steadyfolio is an agent that keeps a USDT / gold (XAUt0) / BTC / ETH portfolio at the split you chose. It rebalances **inside your own Altana passkey wallet** on Celo mainnet. The agent holds only a scoped session key, and that key can call just one function: a non-custodial guard contract that swaps between your own assets.

**For whom:** people who hold savings in dollar stablecoins and want some gold, BTC and ETH exposure. They don't want to watch prices or hand their funds to anyone. **Why it beats today:** the usual way is to rebalance by hand on an exchange, which is custodial, skipped in practice, and costly in time. With Steadyfolio, funds never leave the user's wallet and the chain enforces what the agent may do. Every trade is tagged and visible on Celoscan.

XAUt0 tracks the world gold price (1 token ≈ 1 troy ounce). It is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. **No returns are promised**: rebalancing keeps the risk level you chose, and prices can go down.

> **Status: pilot on Celo mainnet.** The guard contract has Foundry tests but **no third-party audit**. Use small amounts you can afford to lose.

Built for [Agents Open for Business](https://www.loops.house/agents-open-for-business), track **Altana Smart Agentic Wallets**.

| | |
|---|---|
| App | [steadyfolio.vercel.app](https://steadyfolio.vercel.app) |
| Guard contract | v2 (USDT / XAUt0 / WBTC / WETH, CELO sell-only): [`0xa01083B339638006178696C7318ef9E540E2b5D1`](https://celoscan.io/address/0xa01083B339638006178696C7318ef9E540E2b5D1#code) (verified; arguments in `contracts/script/GuardV2Config.sol`) · v1 (USDT / XAUt0 / CELO): [`0x78316fE341703DFCE5028Bb58fE02903AeB80116`](https://celoscan.io/address/0x78316fE341703DFCE5028Bb58fE02903AeB80116#code) (verified source: `contracts/src/RebalanceGuard.sol`) · guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150` (pause only) |
| ERC-8004 agent | **#10196** in the Celo registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` ([registration tx](https://celoscan.io/tx/0xd4825eee0fb679a420a81062befdb2c3469d16fafa753c110dcb6b8b6810d365), tagged; [registration file](https://steadyfolio.vercel.app/agent-registration.json)) |
| Agent wallet / payout | `0x64ad61211c1b0b7f20b3e04b49661f30f152ae78` |
| ERC-8021 attribution tag | `celo_400e6a5862d6` |

## How it works

1. **Create a wallet**: an Altana passkey wallet (Face ID / Touch ID / Windows Hello, no seed phrase).
2. **Deposit**: at least 30 USDT and 19 CELO, sent on the Celo network. Most of the CELO pays Altana's two KeyStore registrations (one for the wallet, one for the session key, about 8.45 CELO each, priced in USD). 10 CELO (enough for one session renewal) is always kept; CELO above that is sold into your mix.
3. **Pick a preset** (USDT / gold / BTC / ETH): Defensive 60/20/10/10, Balanced 40/25/20/15, Growth 25/25/30/20.
4. **Grant access** with two passkey confirmations:
   - first, a session key is granted that may call **only** `RebalanceGuard.rebalanceSwap`, with per-token daily spend caps and a 30-day expiry (each renewal pays another ~8.45 CELO registration);
   - then one tagged owner batch approves the guard for each token, sets the guard's daily limits and removes the any-selector permission the Altana SDK adds on its Orchestrator to every grant (`setCanExecute(..., false)`). Activation verifies on-chain that the guard entry is the only one left.
5. **Every 15 minutes** the agent checks each portfolio. When any asset drifts more than 5 points from its target, or a quarter of its target for a small holding (the 5/25 rule; at most once an hour), it sells the overweight assets and buys the underweight ones. All of this goes out as one tagged Altana `execute` from the user's wallet.
6. **Owner actions** are always available from the dashboard, signed by the user's passkey: change preset, withdraw to USDT, update limits, and stop the agent (pause, revoke the session, remove the guard approvals).

## Architecture

```mermaid
flowchart LR
  user(["User · passkey"]) --> browser["Browser<br/>Next.js UI"]
  cron["cron-job.org<br/>every 15 min"] -- "POST /api/tick" --> api

  subgraph vercel["Vercel"]
    api["API routes<br/>session-key · portfolio · holdings<br/>withdraw-plan · tick"]
  end
  browser -- "onboarding, dashboard" --> api
  api --> db[("Neon Postgres<br/>portfolios · sealed session keys · trades")]

  subgraph celo["Celo mainnet · ERC-8021 tag on every tx"]
    relay["Altana relay"] --> wallet["User's Altana wallet"]
    wallet -- "rebalanceSwap · the only call a session key may make" --> guard["RebalanceGuard<br/>immutable"]
    guard --> router["Uniswap V3<br/>SwapRouter02"]
    keystore["Altana KeyStore<br/>session permissions"]
    registry["ERC-8004 registry<br/>agent 10196"]
  end

  browser -- "owner batches, signed by passkey" --> relay
  api -- "agent execute, signed by session key" --> relay
  api -. "RPC reads: balances, TWAP, guard limits, isValidKey" .-> keystore
```

- **Relayer:** Altana's relay submits each user operation. The user's wallet pays the relay fee in USDT, about 1 cent per batch (measured 0.007–0.018 USDT); KeyStore registrations are paid in CELO. The agent never holds user funds or gas money, and the team never sends funds to user wallets, so every user wallet stays independent.
- **Session keys** are generated on the server, sealed with AES-256-GCM, and never logged or returned by an API. They never reach the browser. The secret is deleted on revoke, invalidation or expiry. Activation is proven on-chain: the server checks the Altana KeyStore before it trusts a grant.
- **Agent tick** (`lib/agent/tick.ts`):
  - reads balances, 30-minute TWAP prices and the guard's remaining limits;
  - plans sells first and funds buys from the sells' `minOut`;
  - sizes each order by quote impact (≤ 50 bps) and simulates it;
  - sends one tagged batch per wallet.
  - A transient revert (price band, daily limit) leaves the session active and retries after an hour. Only an invalid, expired or revoked key stops the portfolio.
- **Guard** (`contracts/src/RebalanceGuard.sol`) is immutable:
  - the output of a swap always goes back to the caller (no recipient parameter);
  - only allowlisted direct pools are used (v2: XAUt0/USDT 0.3%, WBTC/USDT 0.3%, WETH/USDT 0.01%, CELO/USDT 0.01%), and every path starts or ends in USDT;
  - each swap must land within (pool fee + 0.75%) of the 30-minute TWAP;
  - per-wallet daily notional and swap-count limits apply, and limit increases are delayed 24 h;
  - a guardian may only pause and unpause.

## Security model

| Actor | Can | Cannot |
|---|---|---|
| Owner (passkey) | Deposit, withdraw, change preset, set limits, revoke | — |
| Agent (server-held session key) | Call `guard.rebalanceSwap` within the session caps and guard limits | Move funds out, call any other function or contract, raise its limits |
| Attacker holding a session key (or the DB plus `SESSION_ENC_KEY`) | Swap between the wallet's own assets near the TWAP price | Withdraw funds. Worst case: per swap ≤ pool fee + 75 bps vs TWAP (≈ 1.05% on XAUt0/USDT, ≈ 0.76% on CELO/USDT), times the daily notional cap (≈ 50% of the portfolio), so **≈ 0.5% of the portfolio per day** (≈ 1% across a UTC day boundary), plus up to 24 relay fees a day, until the user revokes or the guardian pauses |
| Guardian | Pause / unpause swaps | Anything else |

## Verify the tags

Every transaction Steadyfolio causes carries the ERC-8021 tag `celo_400e6a5862d6`:
- agent rebalances: the Altana `execute` `appCode`;
- owner batches: tagged by `lib/altana/client.ts`, which refuses to build an untagged batch;
- the ERC-8004 registration: viem `withAttribution`.

Known untagged transactions: the guard deployment (sent with Foundry so its source could be verified) and the Altana SDK's own `grantSession` / `revokeSession` transactions, which the SDK sends without the app's attribution.

To check any transaction:

```ts
import { verifyTx } from "@celo/attribution-tags";
import { createPublicClient, http } from "viem";
import { celo } from "viem/chains";

const client = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const r = await verifyTx({ client, hash: "0x…" });
console.log(r?.codes.includes("celo_400e6a5862d6"));
```

## Traction

Production has run since 2026-12-01; since 2026-12-02 cron-job.org calls the agent every 15 minutes.

| Wallet | What happened |
|---|---|
| [`0x45a0b495e0b8904C54caB9Ea4bfad551513eA686`](https://celoscan.io/address/0x45a0b495e0b8904C54caB9Ea4bfad551513eA686) (builder's own wallet, onboarded through the public app) | 2026-12-01: held 30.89 USDT and 8.10 CELO after onboarding fees, granted a guard-only session (daily cap $16.18, 24 swaps, expiry 2026-12-31). First rebalance [`0xf5302a2e…500e`](https://celoscan.io/tx/0xf5302a2e5cfc4bba5b3b052021a8a2653edfedc6b2a1f3383867c7b98344500e), one tagged batch (`altana` + `celo_400e6a5862d6`). |
| [`0x45a0b495e0b8904C54caB9Ea4bfad551513eA686`](https://celoscan.io/address/0x45a0b495e0b8904C54caB9Ea4bfad551513eA686) (same wallet, moved to guard v2) | 2026-12-02: the dashboard's Move flow revoked the v1 session ([`0xd9cc…7d8e`](https://celoscan.io/tx/0xd9cc857d8db81d5cf2888164ef02f2db9b1fe89ae9b112644379902458d17d8e)), cleared v1 approvals and granted a v2 session; the agent on v1 stopped (tick `skipped/guard_limits`). First v2 rebalance [`0x12b7…a05f`](https://celoscan.io/tx/0x12b7527670c49f6680d65be89468b55b3bfa5b6ac455ee20498435126996a05f): sold excess CELO, bought WBTC and WETH, one tagged batch. |

Independent pilot users will be added here as they onboard. The team never funds their wallets.

## Run it locally

Prerequisites: Node.js 24 (tested on 24.21), Foundry (tested on forge 1.5.1), a Postgres database (Neon in production) and a Celo RPC URL.

**There is no testnet mode.** A local app with a real `GUARD_ADDRESS` talks to Celo mainnet: a wallet onboarded on `localhost` holds real funds, and its passkey is bound to `localhost`. Keep `AGENT_PAUSED=true` unless you mean to trade. `npm test` needs none of this: it uses an in-memory Postgres and mocked chain calls; `tests/chain/reads.int.test.ts` reads mainnet only when `CELO_RPC_URL` is set.

```sh
npm install
cp .env.example .env.local      # fill DATABASE_URL, SESSION_ENC_KEY, AUTH_SECRET, TICK_SECRET, GUARD_ADDRESS, …
npx drizzle-kit migrate         # applies drizzle/*.sql to DATABASE_URL
npm run dev                     # http://localhost:3000
npm test                        # Vitest (logic, APIs against an in-memory Postgres, agent tick)
cd contracts && forge build && forge test
```

`POST /api/tick` with `Authorization: Bearer $TICK_SECRET` runs one agent cycle. Production uses a cron-job.org job every 15 minutes; `.github/workflows/tick.yml` does the same once the `APP_URL` and `TICK_SECRET` repository secrets are set.

## Deploy and operate

Every step below that broadcasts on mainnet is run by a person, after a dry run.

1. **Guard** (immutable; rule changes mean a new guard). Arguments live in `contracts/script/GuardV2Config.sol`.
   ```sh
   cd contracts
   GUARDIAN_ADDRESS=0x… forge script script/Deploy.s.sol --fork-url $CELO_RPC_URL                   # dry run
   GUARDIAN_ADDRESS=0x… forge script script/Deploy.s.sol --fork-url $CELO_RPC_URL --broadcast --verify --account <deployer>
   forge script script/PrepareOracles.s.sol --fork-url $CELO_RPC_URL [--broadcast --account <signer>]  # grow each pool's TWAP history to 2000 observations
   ```
2. **App** on Vercel: set the variables from `.env.example` except `AGENT_OWNER_KEY` and `GUARDIAN_KEY`, which stay on the operator's machine. Apply migrations with `npx drizzle-kit migrate`. Deploy from a clean export of tracked files (`git archive`), so no local key or dotenv file is uploaded. Any environment that shares the production database (Preview here) must keep `AGENT_PAUSED=true`, or its tick would trade real portfolios.
3. **Agent identity** (ERC-8004, once): `node --env-file=.env.local --import tsx scripts/register-agent.mts https://<app>` is a dry run; add `--send` to broadcast. Then set `AGENT_ID` on Vercel.
4. **Scheduler:** `POST /api/tick` with `Authorization: Bearer $TICK_SECRET` every 15 minutes (cron-job.org in production; `.github/workflows/tick.yml` as a fallback).

**Monitoring.** The tick posts to a team Telegram chat (`TEAM_TELEGRAM_BOT_TOKEN`, `TEAM_TELEGRAM_CHAT_ID`) when a portfolio fails repeatedly, a tick throws, or a trade attempt is still unresolved and needs a manual receipt check. Each tick also logs an `agent_tick` summary in the Vercel logs.

**Incident response.**
- Stop the agent everywhere: set `AGENT_PAUSED=true` and redeploy. No new rebalances go out; user funds stay where they are.
- Stop swaps on-chain, even from a leaked session key: the guardian (`GUARDIAN_KEY`) calls `pause()` on the guard; `unpause()` resumes. The guardian can do nothing else.
- A single user stops their own agent from the dashboard (revoke session, remove approvals).
- `SESSION_ENC_KEY` has no in-place rotation: secrets sealed with the old key cannot be opened with a new one, so changing it invalidates every session and each user must grant again.

## Repository map

| Path | What |
|---|---|
| `contracts/` | `RebalanceGuard.sol`, Foundry tests, oracle-prep and deploy scripts |
| `lib/rebalance/` | Pure planning: valuation, fee reserve, drift, orders, withdraw-to-USDT |
| `lib/chain/` | Reads: balances, TWAP prices, guard limits, quotes, KeyStore |
| `lib/agent/` | The tick and order sizing |
| `lib/altana/` | Session permissions, server execute + error classification, browser builders, onboarding |
| `lib/db/`, `lib/crypto/` | Drizzle schema/repo, sealed secrets |
| `app/` | UI (onboarding, dashboard) and API routes |
| `docs/` | Design spec, implementation plan, on-chain verification results, handoff notes |

## License

MIT, see [LICENSE](LICENSE). Vendored libraries in `contracts/lib/` keep their own licenses.
