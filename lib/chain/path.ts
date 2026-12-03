import { TOKENS, type AssetId } from "@/lib/config";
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

/** The token a swap path sells: its first 20 bytes, matched against the portfolio's tokens (USDC is only a hop). */
export function pathAsset(path: `0x${string}`): AssetId | null {
  const first = `0x${path.slice(2, 42)}`.toLowerCase();
  return (Object.keys(TOKENS) as (AssetId | "USDC")[]).find((a): a is AssetId => a !== "USDC" && TOKENS[a].address.toLowerCase() === first) ?? null;
}
