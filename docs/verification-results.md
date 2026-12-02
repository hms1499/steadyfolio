# Verification results

Read-only spikes against Celo mainnet (chain 42220) via `https://forno.celo.org`, run 2026-11-28.
Reproduce 2.2: `npx tsx scripts/verify/pools.ts`. Reproduce 2.3: `cd contracts && forge test --match-contract CeloFork --fork-url https://forno.celo.org -vv`.

## 2.2 Pools and tokens

### Tokens
| Token | Address | Decimals |
|---|---|---|
| XAUt0 | `0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff` (from pool `0xbb46...b4f9`) | **6** |
| USDT (symbol `USD₮`) | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | 6 |
| USDC | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | 6 |
| CELO (ERC-20 duality) | `0x471EcE3750Da237f93B8E339c536989b8978a438` | 18 |

### Pools (Uniswap V3 factory `0xAfE208a311B21f13EF87E33A90049fC17A7acDEc`)
Only pools with usable liquidity are in bold. `observe([1800,0])` succeeded on every existing pool (including cardinality-1 pools: a stale single observation extrapolates at the current tick, so `observe` succeeds but is manipulable; a usable TWAP pool needs cardinality >= 2 and an oldest observation older than the window); for TWAP use only pools with cardinality > 1.

| Pair | Fee | Pool | Balances | Liquidity | Cardinality / next | observe ok |
|---|---|---|---|---|---|---|
| **XAUt0/USDT** | 3000 | `0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9` | 23.05 XAUt0 / 99,354 USDT | 1.99e10 | 1800 / 1800 | yes |
| XAUt0/USDT | 100, 500, 10000 | none | | | | |
| **CELO/USDC** | 100 | `0xA1777e082fA1746eB78DD9C1fbB515419CF6e538` | 31,891 CELO / 5,118 USDC | 3.02e16 | 2000 / 2000 | yes |
| CELO/USDC | 500 | `0x0782614772D99c575DEe14DBCB9C4B79EA3cBDCE` | 20 CELO / 1.02 USDC | 4.0e12 | 1 / 1 | yes |
| CELO/USDC | 3000 | `0xeCbc2F008c20729b9239317408367377c5473812` | 142 CELO / 19.0 USDC | 1.03e14 | 500 / 500 | yes |
| CELO/USDC | 10000 | `0xc973c86aFC23Ed731cE1A14d7179003A1601205F` | 13 CELO / 0.85 USDC | 2.6e12 | 1 / 1 | yes |
| **USDC/USDT** | 100 | `0x1a810e0B6c2dd5629AFa2f0c898b9512C6F78846` | 111,824 USDC / 88,858 USDT | 1.60e14 | 1500 / 1500 | yes |
| USDC/USDT | 500 | `0x2392AE4Ba6Daf181CE7343d237b695CdF525E233` | dust | 0 | 1 / 1 | yes |
| USDC/USDT | 3000 | `0x9AfAc41cbd701a184a74475Aa8BDcda6a1a564a1` | dust | 0 | 1 / 1 | yes |
| USDC/USDT | 10000 | none | | | | |
| **CELO/USDT (direct, info)** | 100 | `0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac` | 1,709,831 CELO / 66,010 USDT | 1.10e18 | 2000 / 2000 | yes |
| CELO/USDT | 500 / 3000 / 10000 | `0xB135...820E` / `0x1219...6956` / `0x0f44...bFF` | dust | tiny | 1 / 1 | yes |

Ordering: XAUt0/USDT pool has token0 = USDT, token1 = XAUt0. CELO pools have token0 = CELO.

### Quotes (QuoterV2 `0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8`), $50 USDT in
Impact = 1 - (out50/50)/(outSmall/small) on the same path (small = $1; $10 for XAUt0 because $1 rounds badly in 6-decimal XAUt0). Negative values are rounding noise, i.e. about 0.

| Route | Out | Impact |
|---|---|---|
| USDT > XAUt0 (fee 3000, only pool) | 0.013597 XAUt0 (~$3,677/oz implied) | about 0 bps (-1.5) |
| USDT > CELO direct fee 100 | 831.50 CELO | 1.8 bps |
| USDT > USDC > CELO fees 100/100 (best 2-hop) | 825.96 CELO | 65.7 bps |
| other fee combos / direct 500, 3000, 10000 | useless (>8000 bps, dust pools) | |

Reverse (sell back what was received): XAUt0 > USDT fee 3000: 0.013597 -> 49.693 USDT; CELO > USDC > USDT 100/100: 825.96 -> 49.314 USDT (65.3 bps); CELO > USDT direct 100: 831.50 -> 49.971 USDT (1.8 bps).

Note: the 2-hop route's cost is mostly the USDC/CELO pool (only about $5k USDC deep); the direct CELO/USDT fee-100 pool is far deeper. Round trip XAUt0 costs about 0.6% (50 USDT -> 0.013597 XAUt0 -> 49.693 USDT), i.e. about 0.3% each way (the pool fee).

### Asset decision
Rule: best USDT>CELO route with $50 impact above 100 bps means 2-asset fallback.
Best route is the direct USDT>CELO fee 100 pool, 1.8 bps; even the planned USDT>USDC>CELO route is 65.7 bps, below 100 bps.
**DECISION: 3 assets (USDT / XAUt0 / CELO).** Recommendation for Task 3/4.1: allow USDT<->CELO via the direct fee-100 pool (the 2-hop path is also under the threshold if the guard only supports multi-hop). Caveat: only XAUt0/USDT 3000 exists for gold, with about $99k depth; keep per-swap size small.

### Raw script output
```
XAUt0 0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff { symbol: 'XAUt0', decimals: 6 }
USD₮ 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e 6
USDC 0xcebA9300f2b948710d2653dD7B07f33A8B32118C 6
CELO 0x471EcE3750Da237f93B8E339c536989b8978a438 18
XAUt0/USDT fee 100: no pool
XAUt0/USDT fee 500: no pool
XAUt0/USDT fee 3000: pool 0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9 token0=USD₮ token1=XAUt0 bal XAUt0=23.050846 USD₮=99354.478757 liquidity=19936263672 cardinality=1800 next=1800 observe1800=true
XAUt0/USDT fee 10000: no pool
CELO/USDC fee 100: pool 0xA1777e082fA1746eB78DD9C1fbB515419CF6e538 token0=CELO token1=USDC bal CELO=31891.135011335787286515 USDC=5117.912139 liquidity=30180194319426514 cardinality=2000 next=2000 observe1800=true
CELO/USDC fee 500: pool 0x0782614772D99c575DEe14DBCB9C4B79EA3cBDCE token0=CELO token1=USDC bal CELO=20.225899228807537416 USDC=1.018084 liquidity=4007980816603 cardinality=1 next=1 observe1800=true
CELO/USDC fee 3000: pool 0xeCbc2F008c20729b9239317408367377c5473812 token0=CELO token1=USDC bal CELO=142.288563572565845701 USDC=19.010968 liquidity=103124470039214 cardinality=500 next=500 observe1800=true
CELO/USDC fee 10000: pool 0xc973c86aFC23Ed731cE1A14d7179003A1601205F token0=CELO token1=USDC bal CELO=13.253217854100480827 USDC=0.8498 liquidity=2600184056967 cardinality=1 next=1 observe1800=true
USDC/USDT fee 100: pool 0x1a810e0B6c2dd5629AFa2f0c898b9512C6F78846 token0=USD₮ token1=USDC bal USDC=111823.574169 USD₮=88857.865113 liquidity=160119962137783 cardinality=1500 next=1500 observe1800=true
USDC/USDT fee 500: pool 0x2392AE4Ba6Daf181CE7343d237b695CdF525E233 token0=USD₮ token1=USDC bal USDC=0.000253 USD₮=0.000258 liquidity=0 cardinality=1 next=1 observe1800=true
USDC/USDT fee 3000: pool 0x9AfAc41cbd701a184a74475Aa8BDcda6a1a564a1 token0=USD₮ token1=USDC bal USDC=0.000046 USD₮=0.00004 liquidity=0 cardinality=1 next=1 observe1800=true
USDC/USDT fee 10000: no pool
CELO/USDT fee 100: pool 0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac token0=CELO token1=USD₮ bal CELO=1709831.235499749490577097 USD₮=66009.610927 liquidity=1100719382284198907 cardinality=2000 next=2000 observe1800=true
CELO/USDT fee 500: pool 0xB135EbdE27d366b0D62E579baE4118cB991b820E token0=CELO token1=USD₮ bal CELO=7.616207332031935819 USD₮=0.430504 liquidity=380468713528 cardinality=1 next=1 observe1800=true
CELO/USDT fee 3000: pool 0x1219b06380157f0eA0468F4f714D66e7F89D6956 token0=CELO token1=USD₮ bal CELO=61.833875676947628445 USD₮=5.382956 liquidity=7649156800908 cardinality=1 next=1 observe1800=true
CELO/USDT fee 10000: pool 0x0f44A1c2b66418F784607D2067fE695703809bFF token0=CELO token1=USD₮ bal CELO=0.058216216886891814 USD₮=0.00054 liquidity=0 cardinality=1 next=1 observe1800=true
Quotes: $50 USDT ->
  USDT>XAUt0 USD₮>XAUt0 fees 3000: in 50 -> out 0.013597, impact -1.5 bps
  BEST USDT>XAUt0: USD₮>XAUt0 fees 3000 out=0.013597 impact=-1.5 bps
  USDT>CELO direct USD₮>CELO fees 100: in 50 -> out 831.504498947917049761, impact 1.8 bps
  USDT>CELO direct USD₮>CELO fees 500: in 50 -> out 7.539564409152610869, impact 9687.4 bps
  USDT>CELO direct USD₮>CELO fees 3000: in 50 -> out 40.969233906839518295, impact 9236.1 bps
  USDT>CELO direct USD₮>CELO fees 10000: in 50 -> out 0.057871424718020452, impact 9800.0 bps
  BEST USDT>CELO direct: USD₮>CELO fees 100 out=831.504498947917049761 impact=1.8 bps
  USDT>USDC>CELO USD₮>USDC>CELO fees 100/100: in 50 -> out 825.959396731756661971, impact 65.7 bps
  USDT>USDC>CELO USD₮>USDC>CELO fees 100/500: in 50 -> out 19.758660376085968274, impact 9557.9 bps
  USDT>USDC>CELO USD₮>USDC>CELO fees 100/3000: in 50 -> out 119.529548238416443164, impact 8389.0 bps
  USDT>USDC>CELO USD₮>USDC>CELO fees 100/10000: in 50 -> out 12.250994902491228234, impact 9629.7 bps
  BEST USDT>USDC>CELO: USD₮>USDC>CELO fees 100/100 out=825.959396731756661971 impact=65.7 bps
Reverse (amount received above, sold back) ->
  XAUt0>USDT XAUt0>USD₮ fees 3000: in 0.013597 -> out 49.693158, impact -6.4 bps
  BEST XAUt0>USDT: XAUt0>USD₮ fees 3000 out=49.693158 impact=-6.4 bps
  CELO>USDC>USDT CELO>USDC>USD₮ fees 100/100: in 825.959396731756661971 -> out 49.31402, impact 65.3 bps
  CELO>USDC>USDT CELO>USDC>USD₮ fees 500/100: in 825.959396731756661971 -> out 0.957946, impact 9595.8 bps
  CELO>USDC>USDT CELO>USDC>USD₮ fees 3000/100: in 825.959396731756661971 -> out 16.404026, impact 6600.9 bps
  CELO>USDC>USDT CELO>USDC>USD₮ fees 10000/100: in 825.959396731756661971 -> out 0.618321, impact 9672.2 bps
  BEST CELO>USDC>USDT: CELO>USDC>USD₮ fees 100/100 out=49.31402 impact=65.3 bps
  CELO>USDT direct CELO>USD₮ fees 100: in 831.504498947917049761 -> out 49.971486, impact 1.8 bps
  CELO>USDT direct CELO>USD₮ fees 500: in 831.504498947917049761 -> out 0.091554, impact 9781.5 bps
  CELO>USDT direct CELO>USD₮ fees 3000: in 831.504498947917049761 -> out 1.818255, impact 9446.5 bps
  BEST CELO>USDT direct: CELO>USD₮ fees 100 out=49.971486 impact=1.8 bps
DECISION: best USDT->CELO USD₮>CELO fees 100 impact 1.8 bps; threshold 100 bps => 3 assets (USDT/XAUt0/CELO)
```

## 2.3 Foundry CELO fork spike

Foundry 1.5.1, fork of `https://forno.celo.org`, file `contracts/test/CeloFork.t.sol`.

| Check | Result |
|---|---|
| `vm.deal(addr, 10 ether)` makes `IERC20(CELO).balanceOf(addr)` and `addr.balance` = 10 | pass |
| `IERC20(CELO).approve` then `transferFrom` by spender moves balances | **FAIL**: calls return success and allowance is consumed, but neither `balanceOf` nor native balance changes (CELO transfer precompile is not emulated by forge; no `--celo` flag in 1.5.1). The test now runs and asserts the balances do NOT move (it fails if a later forge emulates the precompile, which would let Task 3 fork-test CELO paths). |
| `deal(USDT, addr, 100e6)` (forge-std), then a real `transfer` | **yes**, works |
| `deal(XAUT0, addr, 1e6)` | **yes**, works |

Consequence: **fail, so Task 3 uses live checks in 3.6 for CELO paths** (CELO approve/transferFrom/swap flows). Fork tests for USDT/XAUt0/USDC paths can rely on `deal`; CELO balances for tests can be set with `vm.deal` but cannot be moved by ERC-20 calls.

## 2.1 Altana spike (done, 2026-11-28)

Script: `scripts/verify/altana.mts` (headless passkey, one step per run; secrets in `.env.spike.local`). Team spike wallet `0x9cd5dc7Fe50d73AB568D18d9F0a16bCf1306a4D7` (created counterfactually, no tx).

| Check | Result |
|---|---|
| First owner `execute` with `feeToken: USDT`, wallet holding 1 CELO + 1 USDT | Refused before sending: `insufficient_funds` "Not enough CELO for the registration: needs about 9.301498 CELO". Nothing was spent. |
| First-action registration fee | **KeyStore root registration ≈ 8.46 CELO** (+10% headroom, refunded), oracle-priced in USD (≈ $0.5 at ~$0.06/CELO), payable only in native CELO. |

| First owner `execute` after topping up to 11 CELO | **CONFIRMED**, tx `0x6f6c4dc2acf5e70d70fdaef0c49725c002dca57d2f04c62bac943daa50b491ed`. `verifyTx` codes: `["altana", "celo_400e6a5862d6"]`. `feeToken: USDT` accepted: relay fee 0.012205 USDT. Registration: 8.4496 CELO (excess refunded in the same tx). |
| `grantSession` to an external key (signer carries only the public key), default `register: true` | First try refused (`insufficient_funds`, needs ~9.29 CELO). After topping up: **granted** in ONE tx (account leg + KeyStore registry leg bundled), `0xbfa80acf07c229d48890623bfa7d69e6088ef59b9f0f376367a091cc4cdbc55e`. Cost: **8.4339 CELO registration** + 0.014153 USDT relay fee (paid in USDT with no `feeToken` given). `isValidKey` → true. **Grant to an external address works**: no spec 6.1 fallback needed. |
| Tag on the grant tx | **None** (`verifyTx` → null). The SDK's grant does not carry the app's attribution: grants are not credited. |
| Session `execute` paying fees in CELO (`[CELO ERC-20, NATIVE]`, the server's `FEE_TOKENS`) | **Refused**: `spend_limit_exceeded` / `NoSpendPermissions`. Fee token CELO ERC-20 alone → "fee token not supported: 0x471E…". Native alone → `NoSpendPermissions`: the CELO fee cap was granted on the ERC-20 address, which the relay doesn't treat as the native fee token. **Production bug: the tick's session would never pay its fee.** |
| Session `execute` paying fees in USDT, $0.10 USDT→XAUt0 via SwapRouter02 | **CONFIRMED**, `0x7424e3f5d8ea6fc484a37b5ca4a4ffea0ff00e5e3763f18add6b17ea6772884b`, codes `["altana", "celo_400e6a5862d6"]`. Relay fee 0.007131 USDT. |
| Session `USDT.transfer` (off the allowlist) | Refused before sending: `call_not_permitted` (`UnauthorizedCall`). |
| Session swap with impossible `amountOutMinimum` | Refused at the relay's simulation ("Too little received", altana code `unknown`). **No fee charged.** Session stays valid. |
| `revokeSession({ session: <secp256k1 public key> })` | **Revoked** in ONE tx (account + registry bundled), `0x92e05ed32d102c5f0f3044941fe47cbc1b1627bf6c028048b1961c1c2e457e87`. Cost 0.005813 USDT, no registration fee. `isValidKey` → false. **No tag** on the revoke tx. |
| Session `execute` after revoke | Refused: "key hash … is unknown" (altana code `unknown`). Our `classifyError` treats it as invalid because `isValidKey` is false. |
| Passkey prompt count per onboarding | Not measurable headless: measure in the 10.4 browser pass. |

Totals for one wallet under option A (KeyStore-registered sessions):
- ≈ 16.9 CELO of registration fees: wallet + one session, ≈ $1.
- Every further grant (renewal, update limits) costs another ≈ 8.43 CELO.
- Relay fees are about 1 cent each, payable in USDT.

Production follow-ups:
1. Pay agent fees in USDT (verified), or grant the fee cap on the native token (unverified, costs another grant to test).
2. Parse the fee from USDT transfers.
3. Deposit asks for ~20 CELO.
4. Grant/revoke can't be tagged through the SDK (candidate for an Altana product review).

## 3.6 Guard deploy (2026-11-28)

| Item | Value |
|---|---|
| RebalanceGuard | `0x78316fE341703DFCE5028Bb58fE02903AeB80116`, **verified** on Celoscan (Etherscan v2) |
| Deploy tx | `0xd6728fd988a1c35afcde8a8182a526db6b14f0c2d6f458d35857a574e8c35060`, from `0x64ad61211c1b0b7f20b3e04b49661f30f152ae78`, untagged by decision (AGENTS.md exception) |
| Cost | 3,443,891 gas × 200 gwei = 0.6888 CELO |
| On-chain immutables read back | router `0x5615…abc4`, usdt `0x4806…3D5e`, intermediate USDC `0xcebA…118C`, guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150`, twapWindow 1800, extraBandBps 75, minNotional 1e6, paused false |
| Allowlist | XAUt0/USDT 3000 (`0xbb46…B4F9`), CELO/USDT 100 (`0x6cde…8Fac`) |
| Oracle prep (3.6 Step 1) | Skipped: the plan raises cardinality only below 150; the pools have 1800 and 2000. `PrepareOracles.s.sol` (target 2000) would have cost ~1–2.5 CELO to add 200 slots to the XAUt0 pool. |

### 3.6 live-check preparation (2026-11-29)

- At Celo block 84,055,889 the spike wallet held 3.116520910957300033 CELO, 0.860698 USDT and 0.000027 XAUt0. All three allowances to the guard and all seven fields from `limitsOf(wallet)` were zero. The guard was unpaused with `minNotional = 1000000`.
- The unsigned Altana `quoteExecute` for the tagged owner batch returned a maximum relay fee of 0.014638 USDT, zero native value and zero fee-token deficit. The batch approves the guard for maxUint256 on each portfolio token and calls `setLimits(5000000, 24)`.
- An unsigned `quoteGrantSession` with the intended permissions and a temporary public key reported a native registration requirement of 9.705068268979319734 CELO. The wallet was about 6.589 CELO short. The quote was incomplete because of the shortfall, so its relay fee remains unknown. Refresh the quote before the grant.
- After the guard's USDT buy, run `node --import tsx scripts/verify/altana.mts guard-spend <tx hash>`. It reads the wallet's daily USDT spend counter at the parent block and the receipt block. Compare the delta with the swap input and the USDT relay fee. Use the reported UTC period starts to detect a day rollover, and check for other activity by that session in the same block.
- Verified this read against the earlier **router** swap in §2.1. USDT spent moved from 0 at block 83,956,369 to 107131 raw units at 83,956,370, matching the 0.10 USDT input plus the 0.007131 USDT relay fee. The guard-path measurement is still pending.

### 3.6 owner setup (2026-11-29)

The approved owner batch succeeded at Celo block 84,056,756. Transaction `0x89285f26bfae60360dc7d2d46a3269c5e2aaee804724cc5240dd0d9a6cb914c7` carried `altana` and `celo_400e6a5862d6` per `verifyTx`. Reads at the receipt block confirmed maxUint256 allowances to the deployed guard for USDT, XAUt0 and CELO. The guard reported a 5 USDT daily limit, 24 swaps per day, zero usage and no pending changes. The only wallet balance change was −0.006998 USDT. The next live action is the guard-only test grant, subject to funding and separate approval. The script now uses the product’s 30-day expiry so the same grant can cover the Task 7.1 batch on the team wallet.

### 3.6 session grant and permission discrepancy (2026-11-29)

The authorized grant landed in one transaction, `0xad4dba39754bede5d3f0e19f92a6e40c7c46740bc8c1aa1c2afab55418a9d673`, at block 84,057,784. The account and registry legs both confirmed. KeyStore returned valid for the session. Session address: `0xABE3a6152718C8a0098d82a7E101Ee8c1cd38b3f`. Public key for historical reads: `0x04f0a96c96075d060f91b64e2bcbfc767c0f5bd6d59fee8d8634d26eba70dd768225eb02828a62cf411ce4501c4bc0eac1c37f79dda4c315080b1a045324ac5683`. The account reported expiry 2026-12-29 13:22:17 UTC and super-admin false. The balance change was −8.781102225025930594 CELO and −0.014268 USDT. The wallet then held 2.335418685931369439 CELO and 2.839432 USDT.

Wallet reads at the receipt block:
- `spendInfos` returned exactly the three approved daily caps: 3 USDT, 0.001 XAUt0 and 60 CELO. Guard limits were 5 USDT and 24 swaps, unused.
- The submitted descriptor specified only the guard and selector `0xaaab53c2`. However, `canExecutePackedInfos` returned two entries: the requested pair and `0xaf140d0416a994aebb3fa6212b16ce6700f09751` with selector `0x32323232`. Porto defines this as `anySelector`, and the [verified target](https://celo.blockscout.com/address/0xaf140d0416a994aebb3fa6212b16ce6700f09751) is named Orchestrator. Read-only `canExecute` checks allowed two unrelated selectors at that target and denied direct USDT approve/transfer. This establishes the scope of the account allowlist. The effects of calling the Orchestrator and the reason it was added remain unverified.
- The strict one-target invariant is unmet. Hold the mainnet swap checks and pilot. Reconcile the extra permission with Altana, or obtain exact approval for an owner-side remediation or revoke. No swap or revoke was submitted.

The owner-side alternative to revoking and registering again was quoted without signing or sending. A tagged owner batch disabling only the Orchestrator wildcard for the existing session via the wallet’s `setCanExecute` returned a maximum relay fee of 0.010162 USDT, zero native value and zero deficit. The quote does not establish whether future session executes will work through the relay after that permission is removed. After any approved change, read the effective allowlist, expiry, caps and KeyStore validity, then request an unsigned relay quote for the intended guard swap before any live swap.

### Follow-up on the Orchestrator permission (2026-11-30)

At Celo block [84,141,115](https://celo.blockscout.com/block/84141115), read-only calls on the team wallet reproduced both packed call permissions, all three daily caps, and a non-super-admin session key. The account allowed the guard swap selector and the Orchestrator selectors for `execute(bytes)` and `withdrawTokens`. It denied direct USDT `approve` and `transfer` and the guard's `setLimits(uint256,uint16)`. These were permission queries. Their return values describe the wallet's selector filter, not the outcome of executing a function.

The installed Porto 0.2.37 `src/viem/RelayActions.ts` reads the Orchestrator address from relay capabilities when authorizing a session. Its `src/viem/Key.ts` adds that target with `Call.anySelector` in `toRelay`. The [Altana grant reference](https://docs.altana.network/sdk/grant-session) documents the application's session policy. The local Porto code explains the additional target observed on-chain.

The wallet's `ORCHESTRATOR()` matched the [verified contract](https://celo.blockscout.com/address/0xaf140d0416a994aebb3fa6212b16ce6700f09751?tab=contract). The normal execute path verifies the signed intent and passes its signer key hash to the wallet. The [active account implementation](https://celo.blockscout.com/address/0x4B5d20CD8a3927B500540d9BcCDDc27385c9fA79?tab=contract) uses that hash for per-call permission checks. Orchestrator's public withdrawal function transfers assets held by the Orchestrator itself. Its simulation entry point cannot commit the simulation on-chain, and its self-call helper requires the contract itself as caller. This source review establishes the documented call paths. Whether the relay requires the wildcard for Steadyfolio remains unverified.

### Team-wallet wildcard removal preflight (2026-11-30)

At Celo block 84,143,852 the existing non-admin session was valid, with the guard swap and Orchestrator wildcard both present. The guard was unpaused with 5 USDT and 24 swaps available. The owner requested an unsigned quote for one tagged wallet self-call to disable the Orchestrator wildcard for this session. Altana quoted 0.010149 USDT maximum fee, zero native value and zero funding deficit. For the before-change comparison, a 1.05 USDT gold buy passed guard simulation and session relay preparation with 286 raw XAUt0 quoted, a 283 raw floor and a 0.017722 USDT maximum fee. Neither preparation was signed or submitted. The owner permission edit awaits explicit approval. Post-change relay preparation and any separately approved live swap are outstanding.

### 3.6 team-wallet decision and unsigned swap checks

On 2026-11-29 the user chose to continue Task 3.6 with the existing Orchestrator permission on the team test wallet. The session remains valid. The relay refused both tagged unsigned preparations (`guard.setLimits` and direct `USDT.approve(guard)`) with `call_not_permitted`. A direct guard simulation succeeded. For the tagged 1.15 USDT purchase the router quoted 0.000313 XAUt0, the encoded minimum was 0.000309 XAUt0, and the session relay quoted a maximum 0.018266 USDT fee with zero deficit. These checks produced no transaction or spend-counter change. Live swaps still require separate approval.

### 3.6 confirmed guard buy and session spend (2026-11-29)

The team wallet authorized exactly 1.15 USDT in, at least 0.000309 XAUt0 out, and at most 0.018266 USDT in relay fees. The verifier used the installed SDK’s Porto prepare/sign/send path with the relay-selected nonce. It checked the tagged calldata, wallet, chain, single call and signed USDT payment maximum before signing that same prepared intent. The separate application-lane quote exceeded the fee cap and was never signed.

The [confirmed swap](https://celoscan.io/tx/0xcb7e451386e3d0532670614a80904fb7b0701bfdf825591955b0c69c1d2481cf) at block 84,058,636 emitted one guard event for the team wallet: 1,150,000 raw USDT in, 313 raw XAUt0 out. The receipt shows 0.000313 XAUt0 delivered to the wallet and 0.008431 USDT in relay fees. `verifyTx` found both `altana` and `celo_400e6a5862d6`.

Between blocks 84,058,635 and 84,058,636 the session’s daily USDT spent rose from 0 to 1.158431 USDT in the same UTC period. The counter includes both the 1.15 USDT guard pull and the actual relay fee. Available session USDT allowance was 1.841569 of 3 USDT. Guard usage rose from zero to 1.15 of 5 USDT and 1 of 24 swaps. Wallet balances after the swap were 1.681001 USDT and 0.000340 XAUt0.

### 7.1 sell-buy batch preview (2026-11-29)

The read-only `guard-batch` preview quoted a 0.000310 XAUt0 sale with minimum proceeds of 1.117742 USDT and a 1.08 USDT purchase with minimum output of 18.810373464697290475 CELO. The team wallet held 0.000027 XAUt0, 0.8537 USDT and 3.116520910957300033 CELO. The guard had its full 5 USDT and 24 swaps available. A separate unsigned grant quote reported a required registration balance of 9.681152 CELO and could not price the relay fee before funding. These are historical pre-funding quotes. The session grant and unsigned negative checks are documented above. The batch receipt is recorded below.

### 7.1 batch and 3.6 CELO sell confirmed (2026-11-29)

**Sell-buy batch.** [Transaction `0x1138…e2048`](https://celoscan.io/tx/0x1138d3c5d19eb0168b204ee26a471576297425a6456c78fa7435c91b97ae2048) confirmed at block 84,059,099 (13:44:17 UTC). A Codex session sent it at 13:44:09 UTC, after the user approved both transactions at 13:42:55 UTC. The workspace ran out of credits mid-turn, so the transaction was never recorded there. It was found by a guard-event scan after the preview showed the gold already spent. Nothing was retried.

The receipt shows two ordered guard events for the team wallet:
- 310 raw XAUt0 sold for 1.129071 USDT, above the 1.1177 floor.
- 1.08 USDT spent on 18.707354182522940224 CELO, above the 18.52 floor.

`verifyTx` found `altana` and `celo_400e6a5862d6`. The relay fee was 0.011582 USDT, within the 0.025924 ceiling. The session's daily USDT spend rose by only that fee, from 1,158,431 to 1,170,013 raw units. The guard pulled 1.08 USDT within the same intent, but the batch's sale had first credited 1.129071 USDT. This suggests the account counts net USDT outflow per intent; that reading is an inference, not yet confirmed.

**CELO sell.** [Transaction `0x07ed…52c1`](https://celoscan.io/tx/0x07ed758f8614bfc2a57880ca4250b8c556e3f79d69f430ddf0dff7ad44bd52c1) confirmed at block 84,059,551 (13:51:49 UTC). Approved bounds: exactly 18.195 CELO in, at least 1.0395 USDT out, and at most 0.025 USDT in relay fees.

Preflight showed:
- quote 1.046372 USDT;
- simulation ok;
- session valid;
- relay maximum fee 0.019024 USDT, zero deficit.

The send path quoted again and refused fees above the ceiling. The run used `executeOrders` with a fee-checking `io.execute` from a one-off scratch script. The guard event reported 1.047660 USDT out. The relay fee was 0.009068 USDT, and `verifyTx` found both codes. The wallet changed by −18.195 CELO and +1.038592 USDT. The session USDT spend rose by the fee only, to 1,179,081 raw units.

**After all four guard swaps.** Guard usage was 4 of 24 swaps, with 0.593269 of 5 USDT notional remaining. Wallet balances were about 2.847773 CELO and 2.757082 USDT. The ongoing reserve is 1 CELO.

Task 3.6's live checks and the 7.1 batch are complete on the team wallet:
- gold buy;
- gold sell plus CELO buy in one batch;
- CELO sell;
- both negative checks.

## Pending (not yet verified)

- 2.1 leftovers: passkey prompt count (browser only, in the 10.4 pass).
- 2.4 Organizer question on the agent wallet field: dropped (user decision 2026-11-28: counting is by tag). Independence of app-sponsored first-action gas: not asked; we sponsor nothing.

## 2.4 Exchange support (desk research 2026-11-28, NOT confirmed in-app)

| Exchange | CELO withdraw on Celo | USDT withdraw on Celo network | Source |
|---|---|---|---|
| Binance | yes (Valora names it) | unclear: a fee table lists a "CELO" network row, not clearly for USDT | Valora help; brokeralmanac.com USDT fee guide (11 Oct 2026) |
| OKX | yes (Valora names it) | probably no (no Celo row in the same fee guide) | same |
| Coinbase | yes (Valora names it) | unknown | Valora help |
| Bybit | unknown | unknown | none found |
| Phemex | delisted CELO 9 Sep 2026 | no | Phemex announcement |

Valora's help article says "most centralized exchanges only support CELO" on the Celo network.
**Risk for onboarding:** the deposit screen tells users to withdraw USDT on the Celo network, which many exchanges may not offer.
Fallbacks to evaluate:
- withdraw CELO and swap part of it to USDT;
- bridge USDT from another chain (e.g. Squid Router).

Confirm on the exchanges the pilot users actually use, in the app's withdraw screen, before writing the guide (10.2).
Sources:
- https://support.valoraapp.com/hc/en-us/articles/24796177023757-How-to-withdraw-Celo-tokens-through-a-crypto-exchange
- https://brokeralmanac.com/guides/cheapest-way-to-withdraw-usdt/
- https://phemex.com/announcements/phemex-will-delist-the-perp-usdt-spot-pair-100459

### Team-wallet Orchestrator wildcard removed (2026-12-01)

With the user's approval, the owner sent one tagged self-call `setCanExecute(sessionKeyHash, Orchestrator, 0x32323232, false)` for the guard session key `0xe282f924…098cf` (`scripts/verify/altana.mts wildcard-off --send`). Transaction [0xc6137d85…9863](https://celoscan.io/tx/0xc6137d85ed98871b274cdc31a4f75cb382c0085add2a463cc4a14e441e689863) succeeded at block 84,206,916 with codes `altana` and `celo_400e6a5862d6`. It emitted `CanExecuteSet(key, 0xaf14…9751, 0x32323232, false)` and paid 0.004781 USDT (quote maximum 0.010361). At the receipt block and at block 84,207,057 `canExecutePackedInfos` returned only the guard `rebalanceSwap` entry. An immediate read through the load-balanced RPC still showed the wildcard; pin reads to the receipt block after a write.

At block 84,207,088 a 1.05 USDT gold buy passed guard simulation and session relay preparation without the wildcard (`guard-swap-quote`): 288 raw XAUt0 quoted, 285 raw floor, 0.019814 USDT maximum fee, zero deficit, guard limits 5 USDT and 24 swaps. Nothing was signed or sent. A preparation does not prove execution through the Orchestrator; a live session swap needs separate approval.

Live session swap without the wildcard (approved 2026-12-01): `guard-swap buy-xaut` sold 1.15 USDT for 316 raw XAUt0 through the guard. Transaction [0x5a0f44b4…4c7f](https://celoscan.io/tx/0x5a0f44b43d1e447ef12b077948561690dce0533a7d8b3230fa430333435a4c7f) carried `altana` and `celo_400e6a5862d6`; the relay fee was 0.008977 USDT and the wallet's USDT changed by −1.158977. The relay executes session swaps through the Orchestrator without the any-selector permission, so the strict one-target session policy is compatible with the relay. Onboarding can disable the SDK-added wildcard with an owner `setCanExecute(..., false)` after the grant.

Renewal safety (2026-12-01, read-only): at block 84,207,862, with the wildcard already gone, the same tagged owner draft still received a relay quote (0.010264 USDT maximum, zero deficit), and an `eth_call` of `setCanExecute(key, Orchestrator, 0x32323232, false)` from the wallet itself returned without revert (the same call from another address reverted). Renewals can therefore always send the removal call.

## Guard v2 assets: WBTC and WETH (read 2026-12-02, block 84,275,252)

Spec: `docs/superpowers/specs/2026-12-02-btc-eth-assets-design.md`.

| Token | Address | Decimals | Bridge (L2StandardBridge predeploy) | Remote token on Ethereum |
|---|---|---|---|---|
| WBTC "Wrapped BTC (Celo native bridge)" | `0x8ac2901dd8a1f17a1a4768a6ba4c3751e3995b2d` | 8 | `0x4200000000000000000000000000000000000010` | `0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599` (WBTC) |
| WETH "Wrapped Ether (Celo native bridge)" | `0xD221812de1BD094f35587EE8E174B07B6167D9Af` | 18 | `0x4200000000000000000000000000000000000010` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` (WETH9) |

Both are `OptimismMintableERC20` v1.4.0-beta.2 (`bridge()`, `remoteToken()`): canonical Celo L2 bridge representations of Ethereum WBTC and WETH9.

| Guard v2 hop | Pool | USDT side | Token side | Observation cardinality |
|---|---|---|---|---|
| XAUt0/USDT 0.3% | `0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9` | 84,363 | 30.56 XAUt0 | 1800 |
| WBTC/USDT 0.3% | `0x57332c214E647063bB4c5A73e5A8b7bbA79Be1E4` | 69,884 | 2.2227 WBTC | 3600 |
| WETH/USDT 0.01% | `0xF55791AfBB35aD42984f18D6Fe3e1fF73D81900c` | 44,673 | 66.2997 WETH | 3600 |
| CELO/USDT 0.01% | `0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac` | 61,075 | 1,795,343 CELO | 2000 |

Fork tests (`contracts/test/RebalanceGuardV2.t.sol`, latest block): USDT→WBTC→USDT and USDT→WETH→USDT round trips through the v2 configuration return >9 of 10 USDT with output to the caller; WETH/USDT 0.3% reverts `HopNotAllowed`. Deploy dry run (no broadcast) succeeded.

### Guard v2 deploy (2026-12-02, user-approved)

| Item | Value |
|---|---|
| RebalanceGuard v2 | `0xa01083B339638006178696C7318ef9E540E2b5D1`, **verified** on Celoscan (Etherscan v2) |
| Deploy tx | `0xc110939c3390c70c8577a98e318f92dd9f587f10769a2a315c0b4592d63ad4ba`, block 84,275,898, from `0x64ad61211c1b0b7f20b3e04b49661f30f152ae78`, untagged by decision (AGENTS.md exception) |
| Cost | 3,549,825 gas × 200 gwei = 0.70997 CELO |
| Immutables read back | router `0x5615…abc4`, usdt `0x4806…3D5e`, intermediate USDC `0xcebA…118C`, guardian `0xA5caD7c4C919c68EbAaEcC1bA124363C10696150`, twapWindow 1800, extraBandBps 75, minNotional 1e6, paused false |
| Portfolio tokens | USDT, XAUt0, WBTC, WETH, CELO: true; USDC: false |
| Allowlist check (eth_call from an unset wallet) | USDT→XAUt0 3000, →WBTC 3000, →WETH 100, →CELO 100 pass the hop check (revert `LimitsNotSet`); USDT→WETH 3000 reverts `HopNotAllowed` |

Switched 2026-12-02: `GUARD_ADDRESS` = v2 on Production and Preview.

### Builder wallet moved to v2 and first v2 rebalance (2026-12-02, user-approved)

Wallet `0x45a0b495e0b8904C54caB9Ea4bfad551513eA686` (the builder's own), via the dashboard Move flow and then `/plan` → `/approve` (Balanced):

| Block | Tx | Step | Tags (`verifyTx`) |
|---|---|---|---|
| 84,276,666 | `0xd9cc857d8db81d5cf2888164ef02f2db9b1fe89ae9b112644379902458d17d8e` | SDK `revokeSession` of the v1 session | none (SDK limitation) |
| 84,276,684 | `0x54d25c66db288ba5a78ea6088599aab4518371c59e81cccb48f72b63664e4906` | zero v1 approvals (USDT, XAUt0, CELO) | `altana`, `celo_400e6a5862d6` |
| 84,276,710 | `0x1d19a19faafa4c4de059ad7226986c861755a16eba2434e6e4e6e43477b3a0a3` | max v2 approvals (5 tokens) + `setLimits` | `altana`, `celo_400e6a5862d6` |
| 84,276,733 | `0x826373f3c229efa6341cf3049604bd919d19f7d829de0884900d0fa33c990f37` | SDK `grantSession` (~8.5 CELO KeyStore fee) | none (SDK limitation) |
| 84,276,759 | `0x4345fa7ae6281f54cb96940a9c95ad9cfa645098fd5a93db9714dd10c8094230` | narrow: remove the Orchestrator wildcard | `altana`, `celo_400e6a5862d6` |
| 84,276,874 | `0x12b7527670c49f6680d65be89468b55b3bfa5b6ac455ee20498435126996a05f` | **first v2 rebalance**: 118.3596 CELO → 6.847173 USDT, 7.778851 USDT → 0.00012968 WBTC, 5.834138 USDT → 0.003514556732750712 WETH | `altana`, `celo_400e6a5862d6` |

Reads after: v1 allowances 0 for all tokens, v2 allowances max for all five, v2 limits $20.467268/day and 24 swaps. The batch used $20.46 of the $20.47 daily notional. Mix after: USDT $18.31 (45.4%), gold $8.16 (20.2%), WBTC $7.76 (19.2%), WETH $5.84 (14.5%), total $40.33; 14.54 CELO left (10 kept + 4.54 dust under the minimum trade). The next authenticated tick returned `[]` (attempt reconciled, portfolio in cooldown). Live-covered: CELO excess sell, WBTC and WETH buys. WBTC/WETH sells remain fork-tested only.
