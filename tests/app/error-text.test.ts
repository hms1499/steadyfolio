import { describe, expect, it } from "vitest";
import { errorText } from "@/app/_components/shell";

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
});
