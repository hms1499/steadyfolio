import { describe, expect, it } from "vitest";
import { errorText, unusedWallet } from "@/app/_components/shell";

describe("errorText", () => {
  it("explains a cancelled or timed-out passkey prompt", () => {
    const e = Object.assign(new Error("The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/"), { name: "NotAllowedError" });
    expect(errorText(e)).toBe("Passkey confirmation was cancelled or timed out. Nothing was signed. Try again when you're ready.");
    expect(errorText(new Error("The operation either timed out or was not allowed."))).toMatch(/^Passkey confirmation was cancelled/);
  });
  it("explains a wallet below the minimum", () => {
    expect(errorText(new Error("below_minimum"))).toBe("Your wallet holds less than the $30 minimum. Add funds on the Deposit step, then continue.");
  });
  it("keeps other messages, first line only", () => {
    expect(errorText(new Error("Setup changed. Check status again.\nstack"))).toBe("Setup changed. Check status again.");
  });
  it("explains a passkey whose wallet never made a transaction, and names that wallet", () => {
    const e = new Error("Picked passkey resolves to wallet 0x33d344298b5a7a857c9cce9b4d0bb1d5c8955e1e, but that wallet has no keys registered in KeyStore yet. Either: (a) you picked the wrong passkey");
    expect(unusedWallet(e)).toBe("0x33d344298b5a7a857c9cce9b4d0bb1d5c8955e1e");
    expect(errorText(e)).toBe("This passkey belongs to wallet 0x33d3…5e1e, which has not made a transaction yet, so it cannot be added from its passkey. If it is in your list, open it there.");
    expect(unusedWallet(new Error("No passkey selected."))).toBeNull();
  });
});
