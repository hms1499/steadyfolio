// Task 2.1 spike: Altana on Celo mainnet with a headless passkey (no browser). One step per run:
//   node --import tsx scripts/verify/altana.mts <create|status|owner|grant|swap|negative|revoke>
//   3.6 live checks: guard-owner | guard-grant | guard-swap <buy-xaut|buy-celo|sell-celo> | guard-negative
// Secrets (headless passkey key, session key) live in .env.spike.local (gitignored) and are never printed.
// guard-spend <swap tx hash> [session public key] reads the USDT spend cap around the swap block.
// guard-grant-quote and guard-batch (without --send) are read-only previews.
// Run each mainnet write only with approval for that action.
// Passkey prompt counts need a real browser and are measured in the 10.4 manual pass instead.
import {
  CELO, NATIVE_TOKEN, altanaErrorOf, createClient, createHeadlessPasskey, keyHashForSessionOrKey, signerFromPasskey, signerFromPrivateKey,
  type Call, type PasskeyCredential, type Session,
} from "@altananetwork/sdk";
import { parseEnv } from "node:util";
import { verifyTx } from "@celo/attribution-tags";
import { appendFileSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import { encodeFunctionData, erc20Abi, formatUnits, parseAbi, parseEventLogs, toFunctionSelector, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildOnboardingCalls, buildSessionGrant } from "../../lib/altana/client";
import { executeOrders, simulateCalls, type GuardCall } from "../../lib/altana/server";
import { tagged, type SpendCap } from "../../lib/altana/session";
import { guardAbi } from "../../lib/chain/guardAbi";
import { publicClient } from "../../lib/chain/client";
import { encodePath } from "../../lib/chain/path";
import { isSessionValid, quoteExactInput, readGuardLimits, readTwapPrices, sessionKeyId, sizeByImpact } from "../../lib/chain/reads";
import { ASSETS, RULES, TOKENS } from "../../lib/config";

import { planGuardBatch } from "./guard-batch";
import { loadGuardSession, prepareGuardSession } from "./guard-session";

const FILE = ".env.spike.local";
const GUARD_SESSION_FILE = ".env.spike.guard.local";
function guardEncKey() {
  const key = process.env.SESSION_ENC_KEY ?? (existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")).SESSION_ENC_KEY : undefined);
  if (!key) throw new Error("configure SESSION_ENC_KEY in .env.local to seal the team guard session");
  return key;
}
async function activeGuardSession(wallet: Hex) {
  const record = loadGuardSession(GUARD_SESSION_FILE, guardEncKey());
  const acct = privateKeyToAccount(record.secret);
  if (!await isSessionValid(wallet, sessionKeyId(acct.publicKey))) {
    unlinkSync(GUARD_SESSION_FILE);
    throw new Error("KeyStore reports an invalid guard session; its sealed key was removed");
  }
  return { ...record, address: acct.address };
}

const ROUTER = "0x5615CDAb10dc425a742d643d949a7F474C01abc4" as const;
const EXACT_INPUT_SINGLE = "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))";
const routerAbi = parseAbi(["function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)"]);
const CODE = process.env.ATTRIBUTION_CODE ?? "celo_400e6a5862d6";
// Phase 2 (3.6 live checks) runs the production builders against the deployed guard.
const GUARD = "0x78316fE341703DFCE5028Bb58fE02903AeB80116" as const;
process.env.GUARD_ADDRESS ??= GUARD;
process.env.ATTRIBUTION_CODE ??= CODE;
process.env.NEXT_PUBLIC_ATTRIBUTION_CODE ??= CODE;
// Tiny caps for the live checks: 3 USDT, ~$3.7 of XAUt0, ~$3.6 of CELO per day.
const GUARD_CAPS: SpendCap[] = [
  { token: TOKENS.USDT.address, limit: 3_000_000n, period: "day" },
  { token: TOKENS.XAUT0.address, limit: 1_000n, period: "day" },
  { token: TOKENS.CELO.address, limit: 60n * 10n ** 18n, period: "day" },
];
const SWAP_USDT = 100_000n; // $0.10
const ANY_SELECTOR = "0x32323232" as const; // Porto Call.anySelector
const accountAbi = parseAbi([
  "function ORCHESTRATOR() view returns (address)",
  "function canExecutePackedInfos(bytes32) view returns (bytes32[])",
  "function setCanExecute(bytes32 keyHash, address target, bytes4 fnSel, bool can)",
]);
const FEE_TOKENS = [TOKENS.CELO.address, NATIVE_TOKEN] as const;

const env = (): Record<string, string> => existsSync(FILE)
  ? Object.fromEntries(readFileSync(FILE, "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]))
  : {};
const need = (k: string) => env()[k] ?? (() => { throw new Error(`${k} missing in ${FILE}: run the earlier step first`); })();
const save = (k: string, v: string) => appendFileSync(FILE, `${k}=${v}\n`, { mode: 0o600 });
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
const out = (label: string, x: unknown) => console.log(`\n## ${label}\n${json(x)}`);

const client = () => createClient({ chains: [CELO], attribution: false, agentIdentity: false });
const owner = () => {
  const credential = JSON.parse(need("SPIKE_PASSKEY")) as PasskeyCredential;
  return { wallet: { address: need("SPIKE_WALLET") as Hex }, signer: signerFromPasskey(credential) };
};
const session = (): Session => {
  const signer = signerFromPrivateKey(need("SPIKE_SESSION_KEY") as Hex); // as lib/altana/server.ts does
  return { walletAddress: need("SPIKE_WALLET") as Hex, signer, publicKey: signer.publicKey, permissions: permissions(), expiry: Number(need("SPIKE_SESSION_EXPIRY")) };
};
// The router stands in for the guard (not deployed yet); caps are tiny on purpose.
const permissions = () => ({
  calls: [{ to: ROUTER as Hex, signature: toFunctionSelector(EXACT_INPUT_SINGLE) }],
  spend: [
    { token: TOKENS.USDT.address, limit: 1_000_000n, period: "day" as const },
    { token: TOKENS.CELO.address, limit: 5n * 10n ** 17n, period: "day" as const },
  ],
});

async function balances(w: Hex) {
  const [celo, usdt, xaut] = await Promise.all([
    publicClient.getBalance({ address: w }),
    ...(["USDT", "XAUT0"] as const).map((a) => publicClient.readContract({ address: TOKENS[a].address, abi: erc20Abi, functionName: "balanceOf", args: [w] })),
  ]);
  return { celo, usdt, xaut };
}
const fmt = (b: Awaited<ReturnType<typeof balances>>) => ({ CELO: formatUnits(b.celo, 18), USDT: formatUnits(b.usdt, 6), XAUt0: formatUnits(b.xaut, 6) });
const diff = (a: Awaited<ReturnType<typeof balances>>, b: Awaited<ReturnType<typeof balances>>) =>
  ({ CELO: formatUnits(b.celo - a.celo, 18), USDT: formatUnits(b.usdt - a.usdt, 6), XAUt0: formatUnits(b.xaut - a.xaut, 6) });
const errInfo = (e: unknown) => {
  const a = altanaErrorOf(e);
  return { altanaCode: a?.code, relayMessage: a?.relayMessage?.split("\n")[0], message: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300) };
};
const tagCheck = async (hash?: Hex) => (hash ? { hash, celoscan: `https://celoscan.io/tx/${hash}`, codes: (await verifyTx({ client: publicClient, hash }))?.codes ?? null } : null);

async function swapCall(minOut?: bigint): Promise<Call> {
  const quote = await quoteExactInput(encodePath([TOKENS.USDT.address, TOKENS.XAUT0.address], [3000]), SWAP_USDT);
  return {
    to: ROUTER, value: 0n,
    data: encodeFunctionData({ abi: routerAbi, functionName: "exactInputSingle", args: [{
      tokenIn: TOKENS.USDT.address, tokenOut: TOKENS.XAUT0.address, fee: 3000, recipient: need("SPIKE_WALLET") as Hex,
      amountIn: SWAP_USDT, amountOutMinimum: minOut ?? (quote * 9900n) / 10000n, sqrtPriceLimitX96: 0n,
    }] }),
  };
}

const steps: Record<string, () => Promise<void>> = {
  // No transaction: a counterfactual wallet registered with the relay.
  async create() {
    if (env().SPIKE_WALLET) throw new Error(`wallet exists already in ${FILE}`);
    const r = await client().createWallet({ signer: createHeadlessPasskey() });
    save("SPIKE_PASSKEY", JSON.stringify((r.signer as ReturnType<typeof createHeadlessPasskey>).credential));
    save("SPIKE_WALLET", r.address);
    out("created (fund it with ~1.5 CELO + ~1 USDT, then run status)", { wallet: r.address });
  },
  async status() {
    const w = need("SPIKE_WALLET") as Hex;
    out("balances", { wallet: w, ...fmt(await balances(w)) });
    if (env().SPIKE_SESSION_KEY) out("session key valid on KeyStore", await isSessionValid(w, sessionKeyId(privateKeyToAccount(need("SPIKE_SESSION_KEY") as Hex).publicKey)));
  },
  // First admin action: owner batch of 2 calls, fee in USDT requested. Also delegates/registers the wallet.
  async owner() {
    const { wallet, signer } = owner();
    const calls = tagged([
      { to: TOKENS.USDT.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [ROUTER, 1_000_000n] }) },
      { to: TOKENS.XAUT0.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [ROUTER, 0n] }) },
    ], CODE, { session: false });
    const before = await balances(wallet.address);
    try {
      const r = await client().execute({ wallet, signer, calls, feeToken: TOKENS.USDT.address });
      out("owner execute (feeToken USDT)", { status: r.status, feeToken: r.feeToken, tag: await tagCheck(r.transactionHash) });
    } catch (e) {
      out("owner execute with feeToken USDT failed, retrying with CELO", errInfo(e));
      const r = await client().execute({ wallet, signer, calls, feeToken: FEE_TOKENS });
      out("owner execute (feeToken CELO)", { status: r.status, feeToken: r.feeToken, tag: await tagCheck(r.transactionHash) });
    }
    out("cost", diff(before, await balances(wallet.address)));
  },
  // Grant to a key the browser never holds: the signer only carries the public key, like lib/altana/client.ts.
  async grant() {
    const { wallet, signer } = owner();
    if (!env().SPIKE_SESSION_KEY) {
      save("SPIKE_SESSION_KEY", generatePrivateKey());
      save("SPIKE_SESSION_EXPIRY", String(Math.floor(Date.now() / 1000) + 3600));
    }
    const acct = privateKeyToAccount(need("SPIKE_SESSION_KEY") as Hex);
    const before = await balances(wallet.address);
    try {
      const r = await client().grantSession({
        wallet, signer, permissions: permissions(), expiry: Number(need("SPIKE_SESSION_EXPIRY")),
        sessionSigner: { type: "privateKey", address: acct.address, publicKey: acct.publicKey, signDigest: async () => { throw new Error("held elsewhere"); } },
      });
      out("grantSession result", r);
    } catch (e) {
      out("grantSession FAILED", errInfo(e));
    }
    out("cost", diff(before, await balances(wallet.address)));
    out("KeyStore isValidKey", await isSessionValid(wallet.address, sessionKeyId(acct.publicKey)));
  },
  // Session-signed $0.10 USDT → XAUt0, tagged like the agent's calls.
  async swap() {
    const s = session();
    const before = await balances(s.walletAddress);
    try {
      // `swap usdt` pays the relay fee in USDT instead of CELO (isolates fee-token spend permissions).
      const pick: Record<string, Hex | readonly Hex[]> = { usdt: TOKENS.USDT.address, celo20: TOKENS.CELO.address, native: NATIVE_TOKEN };
      const feeToken = pick[process.argv[3] ?? ""] ?? FEE_TOKENS;
      const r = await client().execute({ session: s, calls: tagged([await swapCall()], CODE, { session: true }), feeToken });
      out("session swap", { feeTokenRequested: feeToken, status: r.status, feeToken: r.feeToken, tag: await tagCheck(r.transactionHash) });
    } catch (e) {
      out("session swap FAILED", errInfo(e));
    }
    out("balance change (swap + fee)", diff(before, await balances(s.walletAddress)));
  },
  // Off-list call, then a swap that must revert: error codes, and whether a reverted call costs a fee.
  async negative() {
    const s = session();
    const transfer = { to: TOKENS.USDT.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [s.walletAddress, 1n] }) };
    try {
      const r = await client().execute({ session: s, calls: tagged([transfer], CODE, { session: true }), feeToken: TOKENS.USDT.address });
      out("UNEXPECTED: USDT.transfer went through", { status: r.status, tx: r.transactionHash });
    } catch (e) {
      out("USDT.transfer refused (expected)", errInfo(e));
    }
    const before = await balances(s.walletAddress);
    try {
      const r = await client().execute({ session: s, calls: tagged([await swapCall(10n ** 18n)], CODE, { session: true }), feeToken: TOKENS.USDT.address });
      out("impossible-minOut swap", { status: r.status, statusCode: r.statusCode, tag: await tagCheck(r.transactionHash) });
    } catch (e) {
      out("impossible-minOut swap refused", errInfo(e));
    }
    out("charged for the reverted call?", diff(before, await balances(s.walletAddress)));
    out("session still valid", await isSessionValid(s.walletAddress, sessionKeyId(s.publicKey)));
  },
  // Revoke by bare secp256k1 public key (what the dashboard's Stop does), then prove the key is dead.
  async revoke() {
    const { wallet, signer } = owner();
    const s = session();
    try {
      out("revokeSession result", await client().revokeSession({ wallet, signer, session: s.publicKey }));
    } catch (e) {
      out("revokeSession FAILED", errInfo(e));
    }
    out("KeyStore isValidKey after revoke", await isSessionValid(wallet.address, sessionKeyId(s.publicKey)));
    try {
      const r = await client().execute({ session: s, calls: tagged([await swapCall()], CODE, { session: true }), feeToken: TOKENS.USDT.address });
      out("UNEXPECTED: swap after revoke", { status: r.status, tx: r.transactionHash });
    } catch (e) {
      out("swap after revoke refused (expected)", errInfo(e));
    }
  },
  // ---- Phase 2: 3.6 live checks through the deployed guard, with the production code paths ----
  async "guard-owner"() {
    const { wallet, signer } = owner();
    const before = await balances(wallet.address);
    const calls = buildOnboardingCalls({ guard: GUARD, tokens: ASSETS.map((a) => TOKENS[a].address), maxNotionalPerDayUsdt: 5_000_000n });
    const r = await client().execute({ wallet, signer, calls });
    out("approve guard ×3 + setLimits(5 USDT, 24)", { status: r.status, feeToken: r.feeToken, tag: await tagCheck(r.transactionHash) });
    out("cost", diff(before, await balances(wallet.address)));
  },
  async "guard-grant-quote"() {
    const { wallet, signer } = owner();
    // Price the same permission set without persisting a key or starting its 30-day clock.
    const probe = privateKeyToAccount(generatePrivateKey());
    const grant = buildSessionGrant({ sessionAddress: probe.address, sessionPublicKey: probe.publicKey,
      guard: GUARD, caps: GUARD_CAPS, expiry: Math.floor(Date.now() / 1000) + RULES.sessionDays * 86400 });
    const q = await client().quoteGrantSession({ wallet, signer, ...grant });
    out("unsigned grant quote", { wallet: wallet.address, guard: GUARD, days: RULES.sessionDays, caps: GUARD_CAPS,
      complete: q.complete, balances: q.balances, fees: q.lines.map(({ fee, feeToken, reason }) => ({ fee, feeToken, reason })) });
  },
  async "guard-grant"() {
    const { wallet, signer } = owner();
    const { secret, expiry } = prepareGuardSession(GUARD_SESSION_FILE, guardEncKey());
    const acct = privateKeyToAccount(secret);
    if (await isSessionValid(wallet.address, sessionKeyId(acct.publicKey))) {
      out("existing guard session is valid", { address: acct.address, expiry });
      return;
    }
    const before = await balances(wallet.address);
    try {
      const g = buildSessionGrant({ sessionAddress: acct.address, sessionPublicKey: acct.publicKey, guard: GUARD, caps: GUARD_CAPS, expiry });
      const r = await client().grantSession({ wallet, signer, ...g });
      out("grant (guard.rebalanceSwap only)", { status: r.status, tx: r.transactionHash, legs: r.legs });
    } catch (e) {
      throw new Error(`guard grant failed: ${errInfo(e).message}`);
    }
    out("cost", diff(before, await balances(wallet.address)));
    const valid = await isSessionValid(wallet.address, sessionKeyId(acct.publicKey));
    out("KeyStore session", { publicKey: acct.publicKey, valid });
    if (!valid) throw new Error("reconcile the grant receipt before attempting another grant");
  },
  // `guard-swap buy-xaut|buy-celo|sell-celo`: one ~1 USDT swap through executeOrders (the tick's exact path).
  async "guard-swap"() {
    const kind = process.argv[3];
    if (!["buy-xaut", "buy-celo", "sell-celo"].includes(kind)) throw new Error("choose buy-xaut, buy-celo or sell-celo");
    const w = need("SPIKE_WALLET") as Hex;
    const [tokenIn, tokenOut, fee] = kind === "buy-celo" ? [TOKENS.USDT.address, TOKENS.CELO.address, 100]
      : kind === "sell-celo" ? [TOKENS.CELO.address, TOKENS.USDT.address, 100] : [TOKENS.USDT.address, TOKENS.XAUT0.address, 3000];
    const path = encodePath([tokenIn, tokenOut], [fee]);
    // Sell enough CELO for ~1.05 USDT so the guard's 1 USDT notional minimum holds after slippage.
    const amountIn = kind === "sell-celo"
      ? (1_050_000n * 10n ** 18n) / (await quoteExactInput(path, 10n ** 18n))
      : kind === "buy-xaut" ? 1_150_000n : 1_000_000n;
    const quote = await quoteExactInput(path, amountIn);
    const call: GuardCall = { path, amountIn, minOut: (quote * 9900n) / 10000n, deadline: BigInt(Math.floor(Date.now() / 1000) + 600) };
    const sim = await simulateCalls(w, [call]);
    if (!sim.ok) throw new Error(`simulation failed: ${sim.code}`);
    const before = await balances(w);
    const { secret, address, expiry } = await activeGuardSession(w);
    const r = await executeOrders({
      sessionSecret: secret, wallet: w, sessionAddress: address,
      calls: [call], expiry, caps: GUARD_CAPS,
    });
    out(`executeOrders ${kind}`, r.status === "ok" ? { ...r, tag: await tagCheck(r.txHash) } : r);
    out("balance change", diff(before, await balances(w)));
  },
  // Read-only: guard simulation + unsigned session relay quote for a 1.05 USDT gold buy (nothing is signed or sent).
  async "guard-swap-quote"() {
    const w = need("SPIKE_WALLET") as Hex;
    const path = encodePath([TOKENS.USDT.address, TOKENS.XAUT0.address], [3000]);
    const amountIn = 1_050_000n;
    const quote = await quoteExactInput(path, amountIn);
    const call: GuardCall = { path, amountIn, minOut: (quote * 9900n) / 10000n, deadline: BigInt(Math.floor(Date.now() / 1000) + 600) };
    const sim = await simulateCalls(w, [call]);
    const { secret, expiry } = await activeGuardSession(w);
    const signer = signerFromPrivateKey(secret);
    const g = buildSessionGrant({ sessionAddress: signer.address, sessionPublicKey: signer.publicKey, guard: GUARD, caps: GUARD_CAPS, expiry });
    const s: Session = { walletAddress: w, signer, publicKey: signer.publicKey, permissions: g.permissions, expiry: g.expiry };
    const data = encodeFunctionData({ abi: guardAbi, functionName: "rebalanceSwap", args: [call.path, call.amountIn, call.minOut, call.deadline] });
    try {
      const q = await client().quoteExecute({ session: s, calls: tagged([{ to: GUARD, value: 0n, data }], CODE, { session: true }), feeToken: TOKENS.USDT.address });
      out("unsigned session relay quote", { block: await publicClient.getBlockNumber(), sim, quotedXaut0Raw: quote, minOutRaw: call.minOut,
        maxFeeUsdt: formatUnits(q.fee, 6), value: q.value, feeTokenDeficit: q.feeTokenDeficit, limits: await readGuardLimits(w) });
    } catch (e) {
      out("session relay quote failed", { sim, ...errInfo(e) });
    }
  },
  // A preview fixes the sell input, both output floors and the deadline for a separately approved send.
  async "guard-batch"() {
    const args = process.argv.slice(3);
    const send = args[0] === "--send";
    if (args.length && !(send && args.length === 5 && args.slice(1).every((n) => /^[1-9][0-9]*$/.test(n))))
      throw new Error("use guard-batch to preview, then use the arguments printed for that batch");
    const w = need("SPIKE_WALLET") as Hex;
    const code = "celo_400e6a5862d6";
    if (w.toLowerCase() !== "0x9cd5dc7fe50d73ab568d18d9f0a16bcf1306a4d7" ||
        process.env.GUARD_ADDRESS?.toLowerCase() !== GUARD.toLowerCase() || process.env.ATTRIBUTION_CODE !== code ||
        await publicClient.getChainId() !== 42220) throw new Error("expected the team spike wallet, deployed guard and tag on Celo mainnet");

    const [prices, held, limits] = await Promise.all([readTwapPrices(), balances(w), readGuardLimits(w)]);
    const now = BigInt(Math.floor(Date.now() / 1000));
    const deadline = send ? BigInt(args[4]) : now + 600n;
    if (deadline <= now || deadline > now + 600n) throw new Error("preview the batch again for a fresh deadline");
    // Target 1.13 USDT at TWAP. The 1.15 USDT gold buy in 3.6 supplies the inventory.
    const sellAmount = send ? BigInt(args[1]) : BigInt(Math.ceil(1.13e6 / prices.XAUT0!));
    const [sell, buy] = await planGuardBatch({ sellAmount, prices, deadline, sizeByImpact });
    if (send) {
      if (sell.minOut < BigInt(args[2]) || buy.minOut < BigInt(args[3])) throw new Error("quote moved below the approved floor; preview again");
      // Use the fresh, equal-or-stricter floors with the approved input amounts and deadline.
    }
    const saleQuote = await quoteExactInput(sell.path, sell.amountIn);
    const neededUsd = Number(saleQuote + buy.amountIn) / 1e6;
    const ready = held.xaut >= sell.amountIn && limits.swapsLeft >= 2 && limits.remainingNotionalUsd >= neededUsd;
    out("guard batch preview", { wallet: w, guard: GUARD, sellXaut0: formatUnits(sell.amountIn, 6), sellMinUsdt: formatUnits(sell.minOut, 6),
      buyUsdt: formatUnits(buy.amountIn, 6), buyMinCelo: formatUnits(buy.minOut, 18), deadline, balances: fmt(held), limits,
      inventoryAndGuardLimitsSufficient: ready, sendArgs: `guard-batch --send ${sell.amountIn} ${sell.minOut} ${buy.minOut} ${deadline}` });
    if (!send) return;
    if (!ready) throw new Error("insufficient gold inventory or guard limits for the two swaps");
    const sim = await simulateCalls(w, [sell, buy]);
    if (!sim.ok) throw new Error(`simulation failed: ${sim.code}`);
    const { secret, address, expiry } = await activeGuardSession(w);
    const result = await executeOrders({ wallet: w, sessionSecret: secret, sessionAddress: address,
      calls: [sell, buy], caps: GUARD_CAPS, expiry });
    if (result.status !== "ok") throw new Error(`batch execution: ${result.code}`);
    out("confirmed guard batch", { txHash: result.txHash });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: result.txHash, timeout: 30_000 });
    const swaps = parseEventLogs({ abi: guardAbi, eventName: "RebalanceSwap", logs: receipt.logs })
      .filter((log) => log.address.toLowerCase() === GUARD.toLowerCase() && log.args.wallet.toLowerCase() === w.toLowerCase());
    const tag = await tagCheck(result.txHash);
    out("receipt evidence", { tag, block: receipt.blockNumber, swaps: swaps.map((log) => log.args) });
    const expected = [[sell, TOKENS.XAUT0.address, TOKENS.USDT.address], [buy, TOKENS.USDT.address, TOKENS.CELO.address]] as const;
    if (receipt.status !== "success" || !tag?.codes?.includes(code) || swaps.length !== 2 ||
        !expected.every(([call, from, to], i) => {
          const e = swaps[i].args;
          return e.tokenIn.toLowerCase() === from.toLowerCase() && e.tokenOut.toLowerCase() === to.toLowerCase() &&
            e.amountIn === call.amountIn && e.amountOut >= call.minOut;
        })) throw new Error(`inspect confirmed transaction ${result.txHash}: batch evidence mismatch`);
  },
  async "guard-spend"() {
    const hash = process.argv[3];
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash ?? "")) throw new Error("expected the swap transaction hash");
    const publicKey = (process.argv[4] ?? privateKeyToAccount(loadGuardSession(GUARD_SESSION_FILE, guardEncKey()).secret).publicKey) as Hex;
    const wallet = need("SPIKE_WALLET") as Hex;
    const { blockNumber, status } = await publicClient.waitForTransactionReceipt({ hash: hash as Hex, timeout: 30_000 });
    if (status !== "success") throw new Error("swap receipt was not successful");
    // IthacaAccount indexes spend by account key hash, which differs from the registry key ID.
    const keyHash = keyHashForSessionOrKey(publicKey);
    const abi = parseAbi(["function spendInfos(bytes32) view returns ((address token,uint8 period,uint256 limit,uint256 spent,uint256 lastUpdated,uint256 currentSpent,uint256 current)[])"]);
    for (const block of [blockNumber - 1n, blockNumber]) {
      const rows = await publicClient.readContract({ address: wallet, abi, functionName: "spendInfos", args: [keyHash], blockNumber: block });
      const usdt = rows.find((r) => r.token.toLowerCase() === TOKENS.USDT.address.toLowerCase() && r.period === 2);
      if (!usdt) throw new Error(`no daily USDT cap for this session at block ${block}`);
      out("USDT spend cap (raw units)", { hash, block, wallet, keyHash, periodStart: usdt.current, limit: usdt.limit, spent: usdt.currentSpent });
    }
  },
  // Read-only: the owner self-call that disables the SDK-added Orchestrator wildcard on the guard session, quoted unsigned.
  async "wildcard-off"() {
    const { wallet, signer } = owner();
    const w = wallet.address;
    if (w.toLowerCase() !== "0x9cd5dc7fe50d73ab568d18d9f0a16bcf1306a4d7" || await publicClient.getChainId() !== 42220)
      throw new Error("expected the team spike wallet on Celo mainnet");
    const { secret, expiry } = await activeGuardSession(w);
    const keyHash = keyHashForSessionOrKey(privateKeyToAccount(secret).publicKey);
    const block = await publicClient.getBlockNumber();
    const read = <T,>(functionName: "ORCHESTRATOR" | "canExecutePackedInfos", args: readonly unknown[] = []) =>
      publicClient.readContract({ address: w, abi: accountAbi, functionName, args, blockNumber: block } as never) as Promise<T>;
    const [orchestrator, packed] = await Promise.all([read<Hex>("ORCHESTRATOR"), read<Hex[]>("canExecutePackedInfos", [keyHash])]);
    // Packed info = target (20 bytes) ‖ 8 zero bytes ‖ selector (4 bytes), as lib/chain/setup.ts reads it.
    const entries = packed.map((p) => ({ target: `0x${p.slice(2, 42)}` as Hex, selector: `0x${p.slice(58, 66)}` as Hex }));
    const wildcard = entries.find((e) => e.target.toLowerCase() === orchestrator.toLowerCase() && e.selector === ANY_SELECTOR);
    out("current session permissions", { block, wallet: w, keyHash, expiry, orchestrator, entries, wildcardPresent: !!wildcard });
    // --quote-anyway: check that renewals, which always send this call, do not fail once the entry is gone.
    if (!wildcard && process.argv[3] !== "--quote-anyway") return;
    const call: Call = { to: w, value: 0n,
      data: encodeFunctionData({ abi: accountAbi, functionName: "setCanExecute", args: [keyHash, orchestrator, ANY_SELECTOR, false] }) };
    const calls = tagged([call], CODE, { session: false });
    const q = await client().quoteExecute({ wallet, signer, calls, feeToken: TOKENS.USDT.address });
    out("unsigned owner draft: setCanExecute(sessionKey, Orchestrator, anySelector, false)", {
      to: call.to, data: calls[0].data, tag: CODE, // tagged() throws unless the last call ends with the tag
      maxFeeUsdt: formatUnits(q.fee, 6), feeToken: q.feeToken, value: q.value, feeTokenDeficit: q.feeTokenDeficit, legs: q.legs.length });
    if (process.argv[3] !== "--send") return;
    // Approved 2026-12-01 for exactly this key and target, with a fee near the 0.010358 USDT quote.
    if (keyHash !== "0xe282f924cb5c4930a601e8fe4adf596c36e2d9b6600045b9af910ae014f098cf" ||
        orchestrator.toLowerCase() !== "0xaf140d0416a994aebb3fa6212b16ce6700f09751" || q.fee > 20_000n || q.value !== 0n || q.feeTokenDeficit !== 0n)
      throw new Error("draft differs from the approved one; preview again");
    const r = await client().execute({ wallet, signer, calls, feeToken: TOKENS.USDT.address });
    out("sent", { status: r.status, tag: await tagCheck(r.transactionHash) });
    const after = await publicClient.readContract({ address: w, abi: accountAbi, functionName: "canExecutePackedInfos", args: [keyHash] });
    out("permissions after", after.map((p) => ({ target: `0x${p.slice(2, 42)}`, selector: `0x${p.slice(58, 66)}` })));
  },
  // The session must not reach setLimits or approve, even on allowlisted contracts.
  async "guard-negative"() {
    const w = need("SPIKE_WALLET") as Hex;
    const { secret, expiry } = await activeGuardSession(w);
    const signer = signerFromPrivateKey(secret);
    const g = buildSessionGrant({ sessionAddress: signer.address, sessionPublicKey: signer.publicKey, guard: GUARD, caps: GUARD_CAPS, expiry });
    const s: Session = { walletAddress: w, signer, publicKey: signer.publicKey, permissions: g.permissions, expiry: g.expiry };
    const attempts: [string, Call][] = [
      ["guard.setLimits", { to: GUARD, value: 0n, data: encodeFunctionData({ abi: guardAbi, functionName: "setLimits", args: [10n ** 12n, 24] }) }],
      ["USDT.approve(guard)", { to: TOKENS.USDT.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [GUARD, 10n ** 12n] }) }],
    ];
    for (const [label, call] of attempts) {
      try {
        await client().quoteExecute({ session: s, calls: tagged([call], CODE, { session: true }), feeToken: TOKENS.USDT.address });
      } catch (e) {
        if (altanaErrorOf(e)?.code !== "call_not_permitted") throw e;
        out(`${label} refused during unsigned relay preparation`, errInfo(e));
        continue;
      }
      throw new Error(`relay did not reject ${label} during preparation`);
    }
  },
};

const step = process.argv[2] ?? "";
if (!steps[step]) { console.error(`usage: altana.mts <${Object.keys(steps).join("|")}>`); process.exit(1); }
steps[step]().catch((e) => { console.error(json(errInfo(e))); process.exit(1); });
