import { createHmac } from "node:crypto";

// Binds recovery to the browser that requested this key. Wallet and session addresses are public.
const name = (wallet: string) => "sf_setup_" + wallet.toLowerCase();
function mac(wallet: string, id: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET missing");
  return createHmac("sha256", secret).update(name(wallet) + "." + id).digest("base64url");
}
export function setupCookie(wallet: string, id: string) {
  return `${name(wallet)}=${id}.${mac(wallet, id)}; HttpOnly; Secure; SameSite=Strict; Path=/api/session-key; Max-Age=31536000`;
}
export function setupId(req: Request, wallet: string) {
  const prefix = name(wallet) + "=";
  const value = req.headers.get("cookie")?.split(";").map(c => c.trim()).find(c => c.startsWith(prefix))?.slice(prefix.length);
  const [id, signature] = value?.split(".") ?? [];
  return id && /^[0-9a-f-]{36}$/.test(id) && signature === mac(wallet, id) ? id : null;
}
