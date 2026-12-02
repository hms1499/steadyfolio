import Image from "next/image";
import Link from "next/link";
import { Instrument_Serif } from "next/font/google";
import { formatUnits } from "viem";
import { ONBOARDING_CELO, RULES } from "@/lib/config";
import RebalanceDemo from "./_landing/rebalance-demo";
import HowItWorks from "./_landing/how-it-works";
import "./_landing/landing.css";

const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400", style: "italic" });
const GUARD_URL = "https://celoscan.io/address/0xa01083B339638006178696C7318ef9E540E2b5D1#code";
const threshold = RULES.driftBps / 100;

const steps = [
  { title: "Choose a preset", body: "Defensive, Balanced or Growth. Each sets a target weight for USDT, gold, BTC and ETH." },
  { title: "Fund your wallet", body: `At least ${RULES.minPortfolioUsd} USDT to invest, plus about ${formatUnits(ONBOARDING_CELO, 18)} CELO to cover the one-time setup.` },
  { title: "Approve the limits", body: `Confirm twice with your passkey: once for a ${RULES.sessionDays}-day agent session, once for the guard and your daily swap limit.` },
  { title: "The agent keeps the mix", body: `When an asset drifts more than ${threshold} points, or a quarter of a small target, it swaps back. At most once an hour.` },
];

const faq = [
  ["Who holds my funds?", "You do. They sit in your own Altana passkey wallet on Celo. Steadyfolio never takes custody."],
  ["What exactly can the agent do?", "Ask the guard contract for one swap at a time between your portfolio assets. The guard checks your daily limits and sends the output back to your wallet. The agent cannot transfer, approve or change your limits."],
  ["How do I stop it?", `Pause the agent or revoke its session from your dashboard. Sessions also end on their own after ${RULES.sessionDays} days.`],
  ["How do I take my money out?", "Withdraw from the dashboard. Withdrawals from Steadyfolio pay out in USDT."],
  ["Is the gold real gold?", "No. XAUt0 tracks the world gold price; it is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge, and track the BTC and ETH prices."],
];

export default function Landing() {
  return (
    <div className={`sf-page ${serif.variable}`}>
      <header className="sf-header">
        <a className="sf-brand" href="#top" aria-label="Steadyfolio home">
          <Image src="/steadyfolio-mark.svg" width={32} height={32} alt="" />STEADYFOLIO
        </a>
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#control">Wallet controls</a>
          <a href="#faq">Questions</a>
          <Link className="sf-open" href="/start">Open app</Link>
        </nav>
      </header>
      <main id="top">
        <section className="sf-hero" aria-labelledby="headline">
          <div>
            <p className="sf-kicker">Portfolio rebalancing on Celo</p>
            <h1 id="headline">Pick your mix.<br /><em>Stay steady.</em></h1>
            <p className="sf-lead">Pick one of three mixes of USDT, gold, BTC and ETH. An agent rebalances your portfolio back to it, inside your own passkey wallet and only through a guard contract that enforces your limits.</p>
            <div className="sf-actions">
              <Link href="/start" className="sf-primary">Set up your wallet</Link>
              <a href="#how" className="sf-textLink">How the agent decides</a>
            </div>
            <ul className="sf-trust">
              <li>Your passkey, your wallet. Steadyfolio never holds your funds.</li>
              <li>The agent can only swap, within a daily limit you set.</li>
              <li>Pause or revoke it any time from your dashboard.</li>
            </ul>
          </div>
          <RebalanceDemo />
        </section>

        <section id="how" className="sf-section" aria-labelledby="how-title">
          <p className="sf-kicker">How it works</p>
          <h2 id="how-title">Four steps, then it runs on its own.</h2>
          <p className="sf-intro">You choose the mix and the limits once. After that the agent checks your portfolio and only trades when an asset leaves its band.</p>
          <HowItWorks steps={steps} />
        </section>

        <section id="control" className="sf-section" aria-labelledby="control-title">
          <p className="sf-kicker">Wallet controls</p>
          <h2 id="control-title">Your money never leaves your wallet.</h2>
          <p className="sf-intro">The agent gets one permission: ask the guard for a swap. The guard checks it against your rules before anything moves.</p>
          <div className="sf-flow">
            <div className="sf-node"><span>You</span><h3>Your passkey</h3><p>Signs the setup and owns the wallet. Nobody else can.</p></div>
            <div className="sf-node sf-link"><span>Holds your funds</span><h3>Your Altana wallet</h3><p>USDT, gold, BTC and ETH stay here between trades.</p></div>
            <div className="sf-node sf-link sf-guard"><span>Checks every swap</span><h3>RebalanceGuard</h3><p>An immutable contract that enforces your limits on chain.</p></div>
            <div className="sf-node sf-link"><span>Where the swap runs</span><h3>Uniswap pools on Celo</h3><p>The output goes straight back to your wallet.</p></div>
            <div className="sf-node sf-agent"><span>Steadyfolio agent</span><h3>A {RULES.sessionDays}-day session key</h3><p>Can call one function on the guard, and nothing else.</p></div>
          </div>
          <div className="sf-rules">
            <div><h3>The guard allows</h3><ul><li>Swaps between USDT, gold, BTC and ETH</li><li>Within your daily USDT limit and swap count</li><li>Output paid back to your wallet only</li></ul></div>
            <div className="sf-no"><h3>The agent cannot</h3><ul><li>Transfer your tokens anywhere</li><li>Approve new spenders</li><li>Change your limits</li></ul></div>
          </div>
          <a className="sf-textLink" href={GUARD_URL}>View the guard contract on Celoscan</a>
        </section>

        <section id="faq" className="sf-section" aria-labelledby="faq-title">
          <p className="sf-kicker">Questions</p>
          <h2 id="faq-title">Questions, answered.</h2>
          <div className="sf-faq">
            {faq.map(([q, a], i) => <details key={q} open={i === 0}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </section>
      </main>

      <section className="sf-cta" aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title">Pick your mix once.</h2>
          <p>Revoke any time. Portfolio values can fall; returns are not guaranteed.</p>
        </div>
        <Link href="/start" className="sf-primary sf-light">Set up your wallet</Link>
      </section>
      <footer className="sf-footer">
        <a className="sf-brand" href="#top"><Image src="/steadyfolio-mark.svg" width={28} height={28} alt="" />STEADYFOLIO</a>
        <div>
          <nav aria-label="Footer"><Link href="/start">Open the app</Link><a href={GUARD_URL}>Guard contract</a><a href="/agent-registration.json">Agent registration</a></nav>
          <p>XAUt0 tracks the world gold price; it is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. Portfolio values can fall. Returns are not guaranteed.</p>
        </div>
      </footer>
    </div>
  );
}
