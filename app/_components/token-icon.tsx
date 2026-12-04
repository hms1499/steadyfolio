import type { AssetId } from "@/lib/config";

/** Local logo per asset (public/tokens, sources in SOURCES.md). A new asset needs its logo here. */
export const TOKEN_ICONS: Record<AssetId, string> = {
  USDT: "/tokens/usdt.png", XAUT0: "/tokens/xaut0.png", WBTC: "/tokens/wbtc.png", WETH: "/tokens/weth.png", CELO: "/tokens/celo.jpg",
};

// alt="": the token's name always sits next to its icon. A plain img: a 16 px local logo gains nothing from the image optimiser.
export function TokenIcon({ asset, size = 16 }: { asset: AssetId; size?: number }) {
  return <img src={TOKEN_ICONS[asset]} alt="" width={size} height={size} className="token-icon" />;
}
