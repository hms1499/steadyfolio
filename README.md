<p align="center">
  <img src="public/steadyfolio-mark.png" alt="Steadyfolio" width="88">
</p>

<h1 align="center">Steadyfolio</h1>

<p align="center">
  <b>Pick your mix. Stay steady.</b><br>
  An agent that keeps your USDT, gold, BTC and ETH at the split you chose, inside your own passkey wallet on Celo.
</p>

<p align="center">
  <a href="https://steadyfolio.vercel.app">Live app</a> ·
  <a href="#how-to-use-steadyfolio">Try it</a> ·
  <a href="https://celoscan.io/address/0xa01083B339638006178696C7318ef9E540E2b5D1#code">Guard contract</a> ·
  <a href="#security-model">Security model</a> ·
  <a href="#quick-start">Run it yourself</a> ·
  <a href="docs/OPERATIONS.md">Operations</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <a href="https://celo.org"><img src="https://img.shields.io/badge/network-Celo%20mainnet-322e25.svg" alt="Celo mainnet"></a>
  <a href="https://www.altana.network"><img src="https://img.shields.io/badge/wallet-Altana%20passkey-005aa8.svg" alt="Altana passkey wallet"></a>
  <a href="https://steadyfolio.vercel.app/agent-registration.json"><img src="https://img.shields.io/badge/ERC--8004-agent%20%2310196-655d4f.svg" alt="ERC-8004 agent 10196"></a>
</p>

<p align="center"><img src="docs/images/home.jpg" alt="The Steadyfolio home page: the wordmark above a live rebalance simulation" width="880"></p>

> **Note for judges** ([Agents Open for Business](https://www.loops.house/agents-open-for-business), track **Altana Smart Agentic Wallets**). Everything runs on Celo mainnet. The agent acts from each user's own Altana wallet under a session key that may call one function, [`RebalanceGuard.rebalanceSwap`](https://celoscan.io/address/0xa01083B339638006178696C7318ef9E540E2b5D1#code), with per-token spend caps and a 30-day expiry. A revoke is one passkey confirmation: see the [revoke tx](https://celoscan.io/tx/0xd9cc857d8db81d5cf2888164ef02f2db9b1fe89ae9b112644379902458d17d8e), after which the agent on that session stopped. Every transaction the app causes carries the ERC-8021 tag `celo_400e6a5862d6` ([how to check](#verify-the-tags)). Status: pilot; the guard has Foundry tests but **no third-party audit**.

## What is Steadyfolio?

Many people keep their savings in dollar stablecoins and want some gold, BTC and ETH next to them. Keeping that split means watching prices and rebalancing by hand, usually on an exchange that holds your money. In practice it gets skipped.

Steadyfolio does the rebalancing for you, without taking your money. You pick one of three mixes. An agent checks your wallet every 15 minutes and, when an asset drifts too far from its target, swaps it back. Your funds never leave your own Altana passkey wallet, and the chain enforces what the agent may do: it holds a session key that can only ask a guard contract for a swap between your own assets, within limits you set. You can see every trade on Celoscan and stop the agent from your dashboard at any time.

XAUt0 tracks the world gold price (1 token ≈ 1 troy ounce). It is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge, and track the BTC and ETH prices. Withdrawals pay out in USDT. **No returns are promised**: rebalancing keeps the risk level you chose, and prices can go down.

## What you can do

| | |
| --- | --- |
| **Create a wallet** | Face ID, Touch ID or Windows Hello creates an Altana wallet on Celo. No seed phrase, no browser extension. |
| **Pick a mix** | Defensive 60/20/10/10, Balanced 40/25/20/15 or Growth 25/25/30/20 (USDT / gold / BTC / ETH). Change it later from the dashboard. |
| **Let the agent rebalance** | Every 15 minutes the agent checks your wallet. It trades only when an asset drifts more than 5 points from its target, or a quarter of the target for a small holding, and at most once an hour. |
| **Set the limits** | A daily USDT limit and swap count on the guard, and per-token spend caps on the session key. The chain rejects anything beyond them. |
| **Watch it work** | The dashboard shows your mix against its targets, why the agent did or did not trade, and every trade with its Celoscan link. |
| **Take money out** | Withdraw to USDT, or send funds out of your wallet, signed by your passkey. |
| **Renew or stop** | Renew access before the 30 days run out (a calendar reminder is one click), or stop the agent: it revokes the session and removes the guard's approvals. |

## How to use Steadyfolio

Open [steadyfolio.vercel.app](https://steadyfolio.vercel.app) and choose **Set up your wallet**. There is no testnet mode: this is real money on Celo mainnet, so start small.

**Create your wallet.** Confirm with your passkey. Keep the passkey in a synced password manager (iCloud Keychain, Google Password Manager) so you can sign in on a new device.

**Deposit.** Send at least 30 USDT and the CELO the page asks for to your new address, on the Celo network. The CELO pays two one-time Altana registration fees of $0.50 each (one for your wallet, one for the agent's access), charged in CELO at the live CELO price, so the page reads the fee and shows the amount. The agent keeps enough CELO for a renewal (at least 10 CELO) and sells only the CELO above that into your mix. The page shows your balance as it arrives.

**Pick a portfolio.** Choose Defensive, Balanced or Growth.

**Grant access.** Confirm twice with your passkey: once to grant the agent a 30-day session that may call only the guard's swap function, once to approve the guard for your tokens and set its daily limits. The app then checks on-chain that the guard is the only thing the session can call.

**Let it run.** The first rebalance buys your target mix. After that the agent trades only when your mix drifts. Open the dashboard to see what it did and why.

## A look inside

<table>
  <tr>
    <td><img src="docs/images/start.jpg" alt="Step 1: create a passkey wallet, with what the agent can and cannot do" width="430"></td>
    <td><img src="docs/images/deposit.jpg" alt="Step 2: the wallet address to fund with USDT and CELO on Celo (blurred here)" width="430"></td>
  </tr>
  <tr>
    <td align="center"><b>Create wallet</b>: a passkey, no seed phrase</td>
    <td align="center"><b>Deposit</b>: USDT and a little CELO, on Celo</td>
  </tr>
  <tr>
    <td><img src="docs/images/plan.jpg" alt="Step 3: three presets with their target weights" width="430"></td>
    <td><img src="docs/images/guard.jpg" alt="What the agent's session key may and may not do, as the guard enforces it" width="430"></td>
  </tr>
  <tr>
    <td align="center"><b>Pick a portfolio</b>: three presets</td>
    <td align="center"><b>The guard</b>: what the agent may do</td>
  </tr>
</table>

| | |
| --- | --- |
| App | [steadyfolio.vercel.app](https://steadyfolio.vercel.app) |
| Guard contract | v2 (USDT / XAUt0 / WBTC / WETH, CELO sell-only): [`0xa01083B339638006178696C7318ef9E540E2b5D1`](https://celoscan.io/address/0xa01083B339638006178696C7318ef9E540E2b5D1#code) (verified; arguments in `contracts/script/GuardV2Config.sol`) · v1 (USDT / XAUt0 / CELO, retired): [`0x78316fE341703DFCE5028Bb58fE02903AeB80116`](https://celoscan.io/address/0x78316fE341703DFCE5028Bb58fE02903AeB80116#code) · guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150` (pause only) |
| ERC-8004 agent | **#10196** in the Celo registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` ([registration tx](https://celoscan.io/tx/0xd4825eee0fb679a420a81062befdb2c3469d16fafa753c110dcb6b8b6810d365), tagged; [registration file](https://steadyfolio.vercel.app/agent-registration.json)) |
| Agent wallet / payout | `0x64ad61211c1b0b7f20b3e04b49661f30f152ae78` |
| ERC-8021 attribution tag | `celo_400e6a5862d6` |

## Quick start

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

The contract tests fork Celo mainnet at a pinned block, so `forge test` needs network access but no secrets: it reads from the public `https://forno.celo.org` unless `CELO_RPC_URL` is set.

`POST /api/tick` with `Authorization: Bearer $TICK_SECRET` runs one agent cycle. Production uses a cron-job.org job every 15 minutes; `.github/workflows/tick.yml` does the same once the `APP_URL` and `TICK_SECRET` repository secrets are set.

## How it works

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

The agent is a server process that holds one session key per user. It never holds user funds or gas money, and the team never sends funds to user wallets.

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

## Documentation

| | |
| --- | --- |
| [Design spec](docs/superpowers/specs/2026-11-27-celo-rebalance-agent-design.md) | Rules, presets, addresses and interfaces: every decided value |
| [Implementation plan](docs/superpowers/plans/2026-11-27-celo-rebalance-agent.md) | The build, task by task |
| [On-chain verification](docs/verification-results.md) | Measured facts: tokens, pools, decimals, fees, the Altana spike |
| [Operations](docs/OPERATIONS.md) | Deploying the guard and the app, the scheduler, monitoring and incident response |
| [Handoff](docs/HANDOFF.md) | Current state, decisions and what is next |
| [Agent registration](https://steadyfolio.vercel.app/agent-registration.json) | The ERC-8004 registration file |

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
