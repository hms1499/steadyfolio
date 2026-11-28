// Task 11.1: register Steadyfolio in the ERC-8004 registry on Celo mainnet from the entry's agent wallet (EOA).
// Dry run (default, sends nothing):  node --env-file=.env.local --import tsx scripts/register-agent.mts https://<app>
// Send (mainnet tx, user only):     node --env-file=.env.local --import tsx scripts/register-agent.mts https://<app> --send
// Needs AGENT_OWNER_KEY (local only, never on Vercel) and ATTRIBUTION_CODE. Afterwards set AGENT_ID on Vercel:
// the registration file serves `registrations` from it, so the agent URI never needs a second tx.
import { buildErc8004RegisterCall, erc8004Registry } from "@altananetwork/sdk";
import { toDataSuffix, verifyTx, withAttribution } from "@celo/attribution-tags";
import { createPublicClient, createWalletClient, erc721Abi, formatEther, http, parseEventLogs, zeroAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

async function main() {
  const [appUrl, flag] = process.argv.slice(2);
  const send = flag === "--send";
  const key = process.env.AGENT_OWNER_KEY as Hex | undefined;
  const code = process.env.ATTRIBUTION_CODE;
  if (!appUrl?.startsWith(send ? "https://" : "http")) throw new Error("usage: register-agent.mts https://<app> [--send] (http only for a dry run)");
  if (!key || !code) throw new Error("AGENT_OWNER_KEY and ATTRIBUTION_CODE must be set");

  const uri = `${appUrl.replace(/\/$/, "")}/agent-registration.json`;
  const file = await fetch(uri).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${uri} -> HTTP ${r.status}`))));
  if (file.type !== "https://eips.ethereum.org/EIPS/eip-8004#registration-v1") throw new Error(`${uri} is not a registration-v1 file`);

  const account = privateKeyToAccount(key);
  const rpc = http(process.env.CELO_RPC_URL ?? "https://forno.celo.org");
  const pub = createPublicClient({ chain: celo, transport: rpc });
  const call = buildErc8004RegisterCall(celo.id, uri);
  console.log({
    from: account.address, balanceCelo: formatEther(await pub.getBalance({ address: account.address })),
    registry: erc8004Registry(celo.id), to: call.to, agentUri: uri, tag: code, tagSuffix: toDataSuffix(code),
  });
  if (!send) return console.log("Dry run: nothing sent. Re-run with --send to broadcast on Celo mainnet.");

  const wallet = createWalletClient({ account, chain: celo, transport: rpc }).extend(withAttribution(code));
  const hash = await wallet.sendTransaction({ to: call.to, data: call.data, value: call.value ?? 0n });
  console.log("sent", hash);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`register reverted: ${hash}`);
  const minted = parseEventLogs({ abi: erc721Abi, eventName: "Transfer", logs: receipt.logs })
    .find((l) => l.address.toLowerCase() === call.to.toLowerCase() && l.args.from === zeroAddress);
  const tagged = (await verifyTx({ client: pub, hash }))?.codes.includes(code) ?? false;
  console.log({ hash, agentId: minted?.args.tokenId?.toString(), tagged, celoscan: `https://celoscan.io/tx/${hash}` });
  if (!tagged) throw new Error("transaction carries no attribution tag: fix the wiring before sending anything else");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
