import { encodePacked } from "viem";

export function encodePath(tokens: `0x${string}`[], fees: number[]): `0x${string}` {
  if (tokens.length < 2 || fees.length !== tokens.length - 1) throw new Error("path: tokens/fees length mismatch");
  const types: ("address" | "uint24")[] = ["address"];
  const values: (string | number)[] = [tokens[0]];
  fees.forEach((f, i) => {
    types.push("uint24", "address");
    values.push(f, tokens[i + 1]);
  });
  return encodePacked(types, values as never);
}
