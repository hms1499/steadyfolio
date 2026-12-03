# Deploy and operate Steadyfolio

How the production instance is deployed, scheduled, monitored and stopped. For a local setup, see [Quick start](../README.md#quick-start).

## Deploy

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

## Monitoring

The tick posts to a team Telegram chat (`TEAM_TELEGRAM_BOT_TOKEN`, `TEAM_TELEGRAM_CHAT_ID`) when a portfolio fails repeatedly, a tick throws, or a trade attempt is still unresolved and needs a manual receipt check. Each tick also logs an `agent_tick` summary in the Vercel logs.

## Incident response

- Stop the agent everywhere: set `AGENT_PAUSED=true` and redeploy. No new rebalances go out; user funds stay where they are.
- Stop swaps on-chain, even from a leaked session key: the guardian (`GUARDIAN_KEY`) calls `pause()` on the guard; `unpause()` resumes. The guardian can do nothing else.
- A single user stops their own agent from the dashboard (revoke session, remove approvals).
- `SESSION_ENC_KEY` has no in-place rotation: secrets sealed with the old key cannot be opened with a new one, so changing it invalidates every session and each user must grant again.
