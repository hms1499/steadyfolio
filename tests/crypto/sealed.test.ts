import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { seal, unseal } from "@/lib/crypto/sealed";

const key = randomBytes(32).toString("base64");
describe("sealed", () => {
  it("round-trips", () => expect(unseal(seal("0xsecret", key), key)).toBe("0xsecret"));
  it("two seals differ", () => expect(seal("a", key)).not.toBe(seal("a", key)));
  it("has v1 prefix", () => expect(seal("a", key).startsWith("v1:")).toBe(true));
  it("tampered ciphertext throws", () => {
    const b = Buffer.from(seal("hello", key).slice(3), "base64");
    b[13] ^= 1;
    expect(() => unseal("v1:" + b.toString("base64"), key)).toThrow();
  });
  it("wrong key throws", () => expect(() => unseal(seal("a", key), randomBytes(32).toString("base64"))).toThrow());
  it("rejects bad key length and prefix", () => {
    expect(() => seal("a", randomBytes(16).toString("base64"))).toThrow();
    expect(() => unseal("v2:abc", key)).toThrow();
  });
  it("aad must match", () => {
    const s = seal("a", key, "0xabc");
    expect(unseal(s, key, "0xabc")).toBe("a");
    expect(() => unseal(s, key, "0xabd")).toThrow();
    expect(() => unseal(s, key)).toThrow();
  });
});
