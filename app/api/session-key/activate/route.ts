import { isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { isSessionValid, sessionKeyId } from "@/lib/chain/reads";
import { PRESETS, type PresetId } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import { issueAuthCookie } from "@/lib/auth";
import { getRepo } from "@/lib/db/client";

const err = (error: string, status: number) => Response.json({ error }, { status });
// Postgres unique_violation; drizzle wraps driver errors in `cause`.
const isUniqueViolation = (e: unknown) => [e, (e as { cause?: unknown })?.cause].some((x) => (x as { code?: string })?.code === "23505");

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
  // R18: the KeyStore keys sessions by keccak(publicKey), derived from our own secret, not from the request.
  const account = privateKeyToAccount(unseal(row.secretEnc, encKey, row.address) as `0x${string}`);
  if (account.address.toLowerCase() !== row.address) return err("session key mismatch", 500);
  if (!(await isSessionValid(wallet, sessionKeyId(account.publicKey)))) return err("session not granted on-chain", 409);

  const live = await repo.getLivePortfolio(wallet);
  let portfolioId = live?.id;
  if (preset !== undefined) {
    if (live) return err("portfolio already exists", 409);
    try {
      portfolioId = await repo.createPortfolio(await repo.ensureUser(wallet), preset, PRESETS[preset as PresetId]);
    } catch (e) {
      if (isUniqueViolation(e)) return err("portfolio already exists", 409);
      throw e;
    }
  } else if (!live) return err("preset required", 400);

  // Activated after the portfolio check so a refused activate never retires the running session.
  await repo.activateSession(wallet, sessionAddress, row.expiresAt, row.caps);
  return Response.json({ portfolioId }, { headers: { "set-cookie": issueAuthCookie(wallet) } });
}
