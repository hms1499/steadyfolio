import { describe, expect, it } from "vitest";
import { mergeWallets, withWallet, type StoredWallet } from "@/lib/altana/browser";

const w = (address: string, id = "c") => ({ address, credential: { id, publicKey: "0x00" } }) as unknown as StoredWallet;
const A = w("0x00000000000000000000000000000000000000aA"), B = w("0x00000000000000000000000000000000000000bb");

describe("wallet list", () => {
  it("adds a new wallet at the end and replaces a known one in place, matching addresses case-insensitively", () => {
    expect(withWallet([A], B)).toEqual([A, B]);
    const again = w(A.address.toLowerCase(), "new");
    expect(withWallet([A, B], again)).toEqual([again, B]);
  });
  it("includes a current wallet saved before the list existed", () => {
    expect(mergeWallets(null, A)).toEqual([A]);
    expect(mergeWallets([B], A)).toEqual([B, A]);
    expect(mergeWallets([A, B], w(A.address.toLowerCase()))).toEqual([A, B]);
    expect(mergeWallets(null, null)).toEqual([]);
  });
});
