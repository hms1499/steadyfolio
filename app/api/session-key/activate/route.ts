import { isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { isSessionValid, sessionKeyId } from "@/lib/chain/reads";
import { setupSnapshot } from "@/lib/altana/setup-state";
import { setupId } from "@/lib/altana/setup-cookie";
import { readGrant } from "@/lib/chain/setup";
import { publicClient } from "@/lib/chain/client";
import type { SpendCapJson } from "@/lib/altana/session";
import { PRESETS, type PresetId } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import { issueAuthCookie } from "@/lib/auth";
import { getRepo } from "@/lib/db/client";

const err = (error: string, status: number) => Response.json({ error }, { status });
// The owner's wildcard removal can lag on a load-balanced RPC; clients retry this one.
const NOT_NARROWED = "session not narrowed on-chain";
/**
 * Spec 6.1 step 3: the on-chain grant is the proof of wallet ownership. With `preset` it creates the portfolio
 * (409 if one is live); without it, it renews the session of the existing portfolio.
 */
export async function POST(req: Request) {
  const encKey = process.env.SESSION_ENC_KEY;
  if (!encKey) return err("server misconfigured", 500);
  const body = await req.json().catch(() => null);
  const { wallet, sessionAddress, preset } = body ?? {};
  if (typeof wallet !== "string" || !isAddress(wallet) || typeof sessionAddress !== "string" || !isAddress(sessionAddress))
    return err("invalid address", 400);
  if (preset !== undefined && !Object.hasOwn(PRESETS, preset)) return err("unknown preset", 400);

  const repo = getRepo();
  const row = await repo.getPendingSession(wallet, sessionAddress);
  if (!row?.secretEnc || !row.expiresAt) return err("no pending session", 404);
  if (row.setup && setupId(req, wallet) !== row.id) return err("setup belongs to another browser", 403);
  if (row.expiresAt.getTime() <= Date.now() || row.setup?.closing) return err("setup closed or expired", 409);
  // R18: the KeyStore keys sessions by keccak(publicKey), derived from our own secret, not from the request.
  const account = privateKeyToAccount(unseal(row.secretEnc, encKey, row.address) as `0x${string}`);
  if (account.address.toLowerCase() !== row.address) return err("session key mismatch", 500);
  if (!(await isSessionValid(wallet, sessionKeyId(account.publicKey)))) return err("session not granted on-chain", 409);

  if (row.setup) {
    const chain = await setupSnapshot(row);
    if (chain.grant === "wildcard") return err(NOT_NARROWED, 409);
    if (chain.guard.toLowerCase() !== process.env.GUARD_ADDRESS?.toLowerCase() || chain.grant !== "valid" || !chain.limitsMatch || chain.missingApprovals.length || chain.expired)
      return err("on-chain setup differs from the requested permissions", 409);
  } else {
    const guard = process.env.GUARD_ADDRESS as `0x${string}` | undefined;
    if (!guard) return err("server misconfigured", 500);
    const grant = await readGrant(wallet, account.publicKey, guard, Math.floor(row.expiresAt.getTime() / 1000),
      row.caps as SpendCapJson[], await publicClient.getBlockNumber());
    if (grant === "wildcard") return err(NOT_NARROWED, 409);
    if (grant !== "valid") return err("on-chain grant differs from the requested permissions", 409);
  }

  const cookie = issueAuthCookie(wallet);
  const result = await repo.activateSession(wallet, sessionAddress, row.expiresAt, row.caps,
    preset === undefined ? undefined : { preset, targets: PRESETS[preset as PresetId] });
  if (result.error) return err(result.error, result.status);
  return Response.json({ portfolioId: result.portfolioId }, { headers: { "set-cookie": cookie } });
}
