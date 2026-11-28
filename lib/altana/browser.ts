// Browser-only Altana helpers: the client and the wallet the user created on this device.
import { CELO, createClient, signerFromPasskey, type PasskeyCredential } from "@altananetwork/sdk";
import { useMemo, useSyncExternalStore } from "react";
import type { PresetId } from "@/lib/config";

type Hex = `0x${string}`;
export type StoredWallet = { address: Hex; credential: PasskeyCredential };

// attribution: false — owner batches are tagged by lib/altana/client.ts already.
// agentIdentity: false — otherwise every user wallet registers as an ERC-8004 agent in an extra, untagged tx.
export const altana = () => createClient({ chains: [CELO], attribution: false, agentIdentity: false });

const WALLET_KEY = "steadyfolio.wallet";
const PRESET_KEY = "steadyfolio.preset";

// Public data only (address + passkey public credential). Session secrets never reach the browser.
export const saveWallet = (w: StoredWallet) => localStorage.setItem(WALLET_KEY, JSON.stringify(w));
export const savePreset = (p: PresetId) => localStorage.setItem(PRESET_KEY, p);
export const signerOf = (w: StoredWallet) => signerFromPasskey(w.credential);

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/** undefined while rendering on the server / before hydration, null when nothing is stored. */
function useStored<T>(key: string): T | null | undefined {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => undefined);
  return useMemo(() => {
    if (raw === undefined) return undefined;
    try { return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
  }, [raw]);
}
export const useWallet = () => useStored<StoredWallet>(WALLET_KEY);
export function usePreset(): PresetId | null | undefined {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(PRESET_KEY), () => undefined);
  return raw === undefined ? undefined : (raw as PresetId | null);
}
