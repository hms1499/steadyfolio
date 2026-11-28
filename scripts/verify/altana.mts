// Task 2.1 spike: Altana on Celo mainnet with a headless passkey (no browser). One step per run:
//   node --import tsx scripts/verify/altana.mts <create|status|owner|grant|swap|negative|revoke>
// Secrets (headless passkey key, session key) live in .env.spike.local (gitignored) and are never printed.
// Every step except create/status sends mainnet transactions: run only with the user's OK.
// Passkey prompt counts need a real browser and are measured in the 10.4 manual pass instead.
import {
  CELO, NATIVE_TOKEN, altanaErrorOf, createClient, createHeadlessPasskey, signerFromPasskey, signerFromPrivateKey,
  type Call, type PasskeyCredential, type Session,
} from "@altananetwork/sdk";
import { verifyTx } from "@celo/attribution-tags";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, formatUnits, parseAbi, toFunctionSelector, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { tagged } from "../../lib/altana/session";
import { publicClient } from "../../lib/chain/client";
import { encodePath } from "../../lib/chain/path";
import { isSessionValid, quoteExactInput, sessionKeyId } from "../../lib/chain/reads";
import { TOKENS } from "../../lib/config";

const FILE = ".env.spike.local";
const ROUTER = "0x5615CDAb10dc425a742d643d949a7F474C01abc4" as const;
const EXACT_INPUT_SINGLE = "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))";
const routerAbi = parseAbi(["function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)"]);
const CODE = process.env.ATTRIBUTION_CODE ?? "celo_400e6a5862d6";
const SWAP_USDT = 100_000n; // $0.10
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
};

const step = process.argv[2] ?? "";
if (!steps[step]) { console.error(`usage: altana.mts <${Object.keys(steps).join("|")}>`); process.exit(1); }
steps[step]().catch((e) => { console.error(json(errInfo(e))); process.exit(1); });
