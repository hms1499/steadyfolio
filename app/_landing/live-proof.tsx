import { cacheLife } from "next/cache";
import { getRepo } from "@/lib/db/client";

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

/** Proof the agent runs on mainnet: confirmed rebalances so far and a link to the newest. Hidden until there is one. */
export default async function LiveProof() {
  "use cache";
  cacheLife("minutes");
  let last = null;
  try { last = await getRepo().lastRebalance(); } catch { /* no database at build time, or it is down: show nothing */ }
  if (!last) return null;
  return (
    <p className="sf-live">
      <b>Live on Celo mainnet</b>
      <span>{last.count} {last.count === 1 ? "rebalance" : "rebalances"} so far · latest {when.format(last.at)} UTC</span>
      <a href={`https://celoscan.io/tx/${last.txHash}`}>View on Celoscan</a>
    </p>
  );
}
