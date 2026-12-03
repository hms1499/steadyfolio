import { afterEach, describe, expect, it, vi } from "vitest";
import { signedGet } from "@/lib/altana/browser";

describe("signedGet", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const stubGet = (get: () => Promise<unknown>) => vi.stubGlobal("navigator", { credentials: { get } });

  it("reports the signature once the passkey returns an assertion, before the wallet waits for Celo", async () => {
    const assertion = { id: "a" };
    stubGet(async () => assertion);
    const onSigned = vi.fn();
    expect(await signedGet(onSigned)({})).toBe(assertion);
    expect(onSigned).toHaveBeenCalledOnce();
  });
  it("does not report a cancelled prompt", async () => {
    stubGet(async () => { throw Object.assign(new Error("not allowed"), { name: "NotAllowedError" }); });
    const onSigned = vi.fn();
    await expect(signedGet(onSigned)({})).rejects.toThrow("not allowed");
    stubGet(async () => null);
    expect(await signedGet(onSigned)({})).toBeNull();
    expect(onSigned).not.toHaveBeenCalled();
  });
});
