import type { AssetId } from "@/lib/config";
import { ASSET_COLOR } from "./data";

/** Local logo per asset (public/tokens, sources in SOURCES.md). An asset without one shows a disc in its colour. */
export const TOKEN_ICONS: Partial<Record<AssetId, string>> = {
  XAUT0: "/tokens/xaut0.png", WBTC: "/tokens/wbtc.png", WETH: "/tokens/weth.png", CELO: "/tokens/celo.jpg",
};

// alt="": the token's name always sits next to its icon.
export function TokenIcon({ asset, size = 16 }: { asset: AssetId; size?: number }) {
  const src = TOKEN_ICONS[asset];
  if (!src) return <span className="token-icon" aria-hidden="true" style={{ width: size, height: size, background: ASSET_COLOR[asset] }} />;
  // A plain img: a 16 px local logo gains nothing from the image optimiser.
  return <img src={src} alt="" width={size} height={size} className="token-icon" />;
}
