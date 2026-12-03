// Browser-only Altana helpers: the client and the wallet the user created on this device.
import { CELO, createClient, signerFromPasskey, type PasskeyCredential } from "@altananetwork/sdk";
import { useMemo, useSyncExternalStore } from "react";
import type { PresetId } from "@/lib/config";

type Hex = `0x${string}`;
export type StoredWallet = { address: Hex; credential: PasskeyCredential };

// attribution: false — owner batches are tagged by lib/altana/client.ts already.
// agentIdentity: false — otherwise every user wallet registers as an ERC-8004 agent in an extra, untagged tx.
export const altana = () => createClient({ chains: [CELO], attribution: false, agentIdentity: false });

const WALLET_KEY = "steadyfolio.wallet"; // the current wallet
const WALLETS_KEY = "steadyfolio.wallets"; // every wallet created or recovered on this browser
const PRESET_KEY = "steadyfolio.preset";

const same = (a: StoredWallet, b: StoredWallet) => a.address.toLowerCase() === b.address.toLowerCase();
/** The list with `w` added at the end, or replacing its earlier entry in place. */
export const withWallet = (list: StoredWallet[], w: StoredWallet) =>
  list.some(x => same(x, w)) ? list.map(x => (same(x, w) ? w : x)) : [...list, w];
/** The stored list, plus a current wallet saved before the list existed. */
export const mergeWallets = (list: StoredWallet[] | null | undefined, current: StoredWallet | null | undefined) =>
  current && !list?.some(x => same(x, current)) ? [...(list ?? []), current] : list ?? [];

// Public data only (address + passkey public credential). Session secrets never reach the browser.
export function saveWallet(w: StoredWallet) {
  let list: StoredWallet[] = [];
  try { list = JSON.parse(localStorage.getItem(WALLETS_KEY) ?? "[]"); } catch { /* a corrupt list restarts from this wallet */ }
  localStorage.setItem(WALLETS_KEY, JSON.stringify(withWallet(mergeWallets(list, readCurrent()), w)));
  localStorage.setItem(WALLET_KEY, JSON.stringify(w));
}
function readCurrent(): StoredWallet | null {
  try { return JSON.parse(localStorage.getItem(WALLET_KEY) ?? "null"); } catch { return null; }
}
export const savePreset = (p: PresetId) => localStorage.setItem(PRESET_KEY, p);
/** Passkey sheet text once signing is done: the SDK still waits for Celo (up to a minute on a grant) before returning. */
export const SIGNED_TEXT = "Confirmed. Waiting for Celo to record it, usually under a minute. Keep this page open.";
/** WebAuthn get that calls `onSigned` once the passkey returned an assertion, so the UI can stop asking to confirm. */
export const signedGet = (onSigned: () => void) => async (options: unknown) => {
  const assertion = await navigator.credentials.get(options as CredentialRequestOptions);
  if (assertion) onSigned();
  return assertion;
};
export const signerOf = (w: StoredWallet, onSigned?: () => void) =>
  signerFromPasskey(w.credential, onSigned ? { webAuthn: { getFn: signedGet(onSigned) } } : undefined);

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
/** undefined before hydration, else every wallet this browser knows, in the order they were added. */
export function useWallets(): StoredWallet[] | undefined {
  const list = useStored<StoredWallet[]>(WALLETS_KEY), current = useWallet();
  return useMemo(() => (list === undefined || current === undefined ? undefined : mergeWallets(list, current)), [list, current]);
}
export function usePreset(): PresetId | null | undefined {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(PRESET_KEY), () => undefined);
  return raw === undefined ? undefined : (raw as PresetId | null);
}
