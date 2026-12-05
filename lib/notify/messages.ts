import type { AssetId } from "@/lib/config";

const NAMES: Record<AssetId, string> = { USDT: "USDT", XAUT0: "gold (XAUt0)", WBTC: "BTC (WBTC)", WETH: "ETH (WETH)", CELO: "CELO" };

/** A network fee in USD; a sub-cent fee would otherwise round to a misleading "$0.00". */
export const feeText = (usd: number) => (usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`);

/** User-facing trade notice. Plain facts only: no return promises. */
export function tradeMessage(t: {
  orders: { asset: AssetId; side: "buy" | "sell"; usd: number }[];
  reason: "initial" | "drift";
  driftBps?: number;
  txHash: string;
  feeUsd: number;
}): string {
  const head = t.reason === "initial"
    ? "Initial allocation done."
    : t.driftBps === undefined ? "Portfolio rebalanced to address allocation drift."
    : `Rebalanced: an asset drifted ${(t.driftBps / 100).toFixed(2)}% from its target weight.`;
  const lines = t.orders.map((o) => `${o.side === "sell" ? "Sold" : "Bought"} ${NAMES[o.asset]}: $${o.usd.toFixed(2)}`);
  return [head, ...lines, `Network fee: ${feeText(t.feeUsd)}`, `https://celoscan.io/tx/${t.txHash}`].join("\n");
}

export function sessionInvalidMessage(): string {
  return "The agent's permission on your wallet is no longer valid, so automatic rebalancing has stopped. Grant a new permission to resume.";
}

/** Activity notice for a mix change: the only record of when it happened (portfolios keep no history). */
export function mixChangedMessage(from: string, to: string): string {
  const name = (id: string) => id[0].toUpperCase() + id.slice(1);
  return `Mix changed from ${name(from)} to ${name(to)}. The agent moves toward it on its next checks.`;
}
