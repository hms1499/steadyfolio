import { describe, expect, it } from "vitest";
import { issueAuthCookie, readAuthWallet } from "@/lib/auth";

const W = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01" as const;
const secret = "test-secret-test-secret-test-secret";
const req = (setCookie: string) => new Request("https://x.test", { headers: { cookie: setCookie.split(";")[0] } });
const now = 1_800_000_000;

describe("auth cookie", () => {
  it("round-trips (lowercase) with expected attributes", () => {
    const c = issueAuthCookie(W, { secret, now });
    expect(c).toMatch(/^sf_auth=.+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=604800$/);
    expect(readAuthWallet(req(c), { secret, now: now + 10 })).toBe(W.toLowerCase());
  });
  it("tampered payload or signature -> null", () => {
    const c = issueAuthCookie(W, { secret, now });
    const v = c.split(";")[0];
    const [p, sig] = v.slice("sf_auth=".length).split(".");
    const evil = Buffer.from(JSON.stringify({ w: "0x" + "9".repeat(40), exp: now + 9999 })).toString("base64url");
    expect(readAuthWallet(req(`sf_auth=${evil}.${sig}`), { secret, now })).toBeNull();
    expect(readAuthWallet(req(`sf_auth=${p}.${sig.slice(0, -2)}AA`), { secret, now })).toBeNull();
    expect(readAuthWallet(req(c), { secret: "other-secret-other-secret-other!!", now })).toBeNull();
  });
  it("expired -> null; missing/garbage -> null", () => {
    const c = issueAuthCookie(W, { secret, now });
    expect(readAuthWallet(req(c), { secret, now: now + 604800 })).toBeNull();
    expect(readAuthWallet(new Request("https://x.test"), { secret, now })).toBeNull();
    expect(readAuthWallet(req("sf_auth=garbage"), { secret, now })).toBeNull();
  });
  it("refuses short secret", () => expect(() => issueAuthCookie(W, { secret: "short", now })).toThrow());
});
