import { createHmac, timingSafeEqual } from "node:crypto";

const NAME = "sf_auth";
const MAX_AGE = 7 * 24 * 3600;
type Opts = { secret?: string; now?: number }; // now = unix seconds; both default to env/clock

function secretOf(o?: Opts): string {
  const s = o?.secret ?? process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (>= 32 chars)");
  return s;
}
const nowOf = (o?: Opts) => o?.now ?? Math.floor(Date.now() / 1000);
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/** Full Set-Cookie header value. Wallet is stored (and returned) lowercase. */
export function issueAuthCookie(wallet: `0x${string}`, o?: Opts): string {
  const payload = Buffer.from(JSON.stringify({ w: wallet.toLowerCase(), exp: nowOf(o) + MAX_AGE })).toString("base64url");
  return `${NAME}=${payload}.${sign(payload, secretOf(o))}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}`;
}

/** Returns the lowercase wallet, or null when the cookie is missing, forged or expired. */
export function readAuthWallet(req: Request, o?: Opts): `0x${string}` | null {
  const raw = req.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(NAME + "="));
  const [payload, sig] = raw?.slice(NAME.length + 1).split(".") ?? [];
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload, secretOf(o)));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { w, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof w === "string" && /^0x[0-9a-f]{40}$/.test(w) && typeof exp === "number" && exp > nowOf(o) ? (w as `0x${string}`) : null;
  } catch {
    return null;
  }
}
