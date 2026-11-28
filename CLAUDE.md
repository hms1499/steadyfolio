# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Steadyfolio: an agent that rebalances a preset USDT / XAUt0 (gold) / CELO portfolio from each user's own Altana passkey wallet on Celo mainnet, through a non-custodial guard contract. Hackathon: Agents Open for Business (Loops House), Altana track, deadline Mon 7 Dec 2026 09:00 GMT.

Before changing anything, read the current spec and plan — they hold every decided value (rules, presets, addresses, interfaces):
- `docs/superpowers/specs/2026-11-27-celo-rebalance-agent-design.md`
- `docs/superpowers/plans/2026-11-27-celo-rebalance-agent.md`

## Language
- Talk to the user in Vietnamese (including questions and option lists).
- Code, comments, docs (specs, plans, README) and commit messages in English.
- UI copy in English (global audience). Always state that XAUt0 tracks the world gold price, not physical or local gold (e.g. SJC). Never promise returns.
- Plans are split by task (big tasks → small subtasks), never by day.

## Non-negotiable invariants (real user funds)
- Celo mainnet only (chain id 42220); testnet activity doesn't count.
- Every transaction we cause must carry the ERC-8021 tag `celo_400e6a5862d6` (Altana `execute` → `appCode`; viem → `withAttribution`). Untagged transactions can never be credited later — check the first one with `verifyTx`.
- A session key may only call `RebalanceGuard.rebalanceSwap` (`{to, signature}` lock). Never grant a session `approve`, `transfer` or `setLimits`.
- Session secrets: generated server-side, sealed with AES-256-GCM, never logged, never returned by an API, never stored in the browser, deleted on revoke/invalid/expiry.
- The team never sends funds or CELO to user wallets (they would stop counting as independent users).
- The guard is immutable once deployed: any change to its rules is decided and tested before deploy.

## Workflow
- Single developer: commit directly to `main`; prefixes `feat:`, `chore:`, `docs:`, scoped like `feat(guard): …`.
- Next.js: read the relevant page in `node_modules/next/dist/docs/` before writing Next.js code.
- Loops CLI is not installed globally: run it as `npx loopshouse@0.7.1 … -e agents-open-for-business`. Never pass `--confirm` (create/update of the entry) without the user approving the exact draft.
- Commands: `npm run build`, `npm test` (Vitest), `npm run lint`; contracts: `cd contracts && forge build` and `forge test`. Foundry libs are vendored in `contracts/lib/` (no submodules).
- Vendored libs (re-vendor with `git clone --depth 1`, then delete `.git`): forge-std 1.17.0 (HEAD 15b2df9 on 2026-11-28), OpenZeppelin contracts tag v5.4.0, Uniswap v3-core branch 0.8 (head 6562c52) and v3-periphery branch 0.8 (head b325bb0); SHAs are branch heads checked after vendoring.
