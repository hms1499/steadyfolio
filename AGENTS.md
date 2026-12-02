# AGENTS.md

Shared instructions for every coding agent working on this repo (Claude Code, Codex, Cursor, Gemini CLI, Copilot, …).
`CLAUDE.md` and `GEMINI.md` only point here, so this file is the single source of project rules.

Steadyfolio: an agent that rebalances a preset USDT / XAUt0 (gold) / CELO portfolio from each user's own Altana passkey wallet on Celo mainnet, through a non-custodial guard contract. Hackathon: Agents Open for Business (Loops House), Altana track, deadline Mon 7 Dec 2026 09:00 GMT.

## Start here (every session)

1. Read `docs/HANDOFF.md`: current state, what is in progress, the exact next step, open blockers.
2. Read the spec and plan, which hold every decided value (rules, presets, addresses, interfaces):
   - `docs/superpowers/specs/2026-11-27-celo-rebalance-agent-design.md`
   - `docs/superpowers/plans/2026-11-27-celo-rebalance-agent.md`
3. Read `docs/verification-results.md` for measured on-chain facts (tokens, pools, decimals, asset decision).
4. Before you stop (or when you are near a quota/context limit): commit your work and update `docs/HANDOFF.md`
   (state, next step, anything you learned that is not in the code). Another vendor's agent may continue from it.

## Language
- Talk to the user in Vietnamese (including questions and option lists).
- Code, comments, docs (specs, plans, README, HANDOFF) and commit messages in English.
- UI copy in English (global audience). Always state that XAUt0 tracks the world gold price, not physical gold (no country-specific examples such as SJC: global audience, user decision 2026-12-02). Never promise returns.
- Plans are split by task (big tasks → small subtasks), never by day.

## Non-negotiable invariants (real user funds)
- Celo mainnet only (chain id 42220); testnet activity doesn't count.
- Every transaction we cause must carry the ERC-8021 tag `celo_400e6a5862d6` (Altana `execute` → `appCode`; viem → `withAttribution`). Untagged transactions can never be credited later — check the first one with `verifyTx`.
  Exception (user decision 2026-11-28): contract deployments (e.g. the guard) go untagged via forge so source verification works; organizers only credit tagged txs, they don't require tags, and deploys earn no traction. The Altana SDK's grant/revoke txs are untagged too (SDK limitation, spike 2.1).
- A session key may only call `RebalanceGuard.rebalanceSwap` (`{to, signature}` lock). Never grant a session `approve`, `transfer` or `setLimits`.
- Session secrets: generated server-side, sealed with AES-256-GCM, never logged, never returned by an API, never stored in the browser, deleted on revoke/invalid/expiry.
- The team never sends funds or CELO to user wallets (they would stop counting as independent users).
- The guard is immutable once deployed: any change to its rules is decided and tested before deploy.
- Production (`https://steadyfolio.vercel.app`, the free Vercel domain) and Preview share one Neon branch (`steadyfolio-preview`, user decision 2026-12-01). Preview must keep `AGENT_PAUSED=true` while they share it, or its tick would act on real users' portfolios. Never move users to another hostname: their passkeys are bound to it.
- Never broadcast a mainnet transaction, deploy, or submit/update the hackathon entry without the user's explicit OK for that exact action.

## Workflow
- Single developer: commit directly to `main`; prefixes `feat:`, `chore:`, `docs:`, `fix:`, scoped like `feat(guard): …`. Small commits, one plan subtask each. Push only when the user asks.
- TDD for logic: failing test first, then code. Never claim done without running the commands below and reading their output.
- Next.js 16 (see the block below): read the relevant page in `node_modules/next/dist/docs/` before writing Next.js code.
- Loops CLI is not installed globally: run it as `npx loopshouse@0.7.1 … -e agents-open-for-business`. Never pass `--confirm` (create/update of the entry) without the user approving the exact draft.
- Commands: `npm run build`, `npm test` (Vitest), `npm run lint`; contracts: `cd contracts && forge build` and `forge test`. Foundry libs are vendored in `contracts/lib/` (no submodules).
- Vendored libs (re-vendor with `git clone --depth 1`, then delete `.git`): forge-std 1.17.0 (HEAD 15b2df9 on 2026-11-28), OpenZeppelin contracts tag v5.4.0, Uniswap v3-core branch 0.8 (head 6562c52) and v3-periphery branch 0.8 (head b325bb0); SHAs are branch heads checked after vendoring.
- Keep diffs minimal: reuse existing helpers in `lib/`, no new dependencies for a few lines, no speculative options.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
