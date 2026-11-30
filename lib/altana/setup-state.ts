import type { Hex } from "viem";
import type { sessionKeys } from "@/lib/db/schema";
import { readSetupState } from "@/lib/chain/setup";
import type { SpendCapJson } from "./session";
import type { SetupSnapshot } from "./recovery";

export async function setupSnapshot(row: typeof sessionKeys.$inferSelect): Promise<SetupSnapshot> {
  if (!row.setup || !row.publicKey || !row.expiresAt) throw new Error("Incomplete setup record");
  const descriptor = {
    wallet: row.walletAddress as Hex, preset: row.setup.preset, guard: row.setup.guard,
    maxNotionalPerDayUsdt: row.setup.maxNotionalPerDayUsdt, sessionAddress: row.address as Hex,
    sessionPublicKey: row.publicKey as Hex, caps: row.caps as SpendCapJson[], expiry: Math.floor(row.expiresAt.getTime() / 1000),
  };
  return { ...descriptor, ...await readSetupState(descriptor) };
}
