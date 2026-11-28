import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV = 12;
const TAG = 16;

function keyBuf(keyB64: string): Buffer {
  const k = Buffer.from(keyB64, "base64");
  if (k.length !== 32) throw new Error("SESSION_ENC_KEY must be base64 of 32 bytes");
  return k;
}

/** AES-256-GCM. Output: "v1:" + base64(iv | ciphertext | tag). */
export function seal(plaintext: string, keyB64: string): string {
  const iv = randomBytes(IV);
  const c = createCipheriv("aes-256-gcm", keyBuf(keyB64), iv);
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, ct, c.getAuthTag()]).toString("base64");
}

export function unseal(sealed: string, keyB64: string): string {
  if (!sealed.startsWith("v1:")) throw new Error("unsupported sealed format");
  const b = Buffer.from(sealed.slice(3), "base64");
  if (b.length < IV + TAG) throw new Error("sealed value too short");
  const d = createDecipheriv("aes-256-gcm", keyBuf(keyB64), b.subarray(0, IV));
  d.setAuthTag(b.subarray(b.length - TAG));
  return Buffer.concat([d.update(b.subarray(IV, b.length - TAG)), d.final()]).toString("utf8");
}
