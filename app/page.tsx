import Image from "next/image";
import Link from "next/link";
import { PRESETS, RULES } from "@/lib/config";
import PortfolioPreview from "./_landing/portfolio-preview";
import "./_landing/landing.css";

const goldTarget = (PRESETS.balanced.XAUT0 ?? 0) / 100;
const threshold = RULES.driftBps / 100;
const exampleWeight = goldTarget + threshold + 1;

export default function Landing() {
  return (
    <div className="sf-page">
      <header className="sf-header">
        <a className="sf-brand" href="#top" aria-label="Steadyfolio home">
          <Image src="/steadyfolio-mark.svg" width={32} height={32} alt="" />STEADYFOLIO
        </a>
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#control">Wallet controls</a>
          <Link className="sf-open" href="/start">Open app</Link>
        </nav>
      </header>
      <main id="top">
        <section className="sf-hero" aria-labelledby="headline">
          <div className="sf-intro">
            <p className="sf-kicker">Portfolio rebalancing on Celo</p>
            <h1 id="headline">Set your mix.<br /><em>Stay steady.</em></h1>
            <p className="sf-lead">Choose how much USDT, gold, BTC and ETH to hold. Steadyfolio rebalances toward that mix inside your own passkey wallet.</p>
            <div className="sf-actions">
              <Link href="/start" className="sf-primary">Set up your wallet</Link>
              <a href="#presets" className="sf-textLink">Explore presets</a>
            </div>
          </div>
          <PortfolioPreview />
        </section>
        <section id="how" className="sf-how" aria-labelledby="how-title">
          <div>
            <p className="sf-kicker">How it works</p>
            <h2 id="how-title">When the mix shifts.</h2>
            <p>After the initial allocation, the agent looks for a gap of more than {threshold} percentage points in any asset, or a quarter of its target for a small holding. It can rebalance at most once per hour, within your swap limits.</p>
          </div>
          <div className="sf-example">
            <div className="sf-exampleHead"><strong>Gold in the Balanced preset</strong><small>Example</small></div>
            {[[ "Target weight", goldTarget ], [ "After a price move", exampleWeight ]].map(([label, value]) => (
              <div className="sf-barRow" key={label}><span>{label}</span><b>{value}%</b>
                <div aria-hidden="true"><i style={{width: value + "%"}} /></div>
              </div>
            ))}
            <p>A {exampleWeight - goldTarget}-point gap crosses the threshold. The agent can sell some gold to move back toward {goldTarget}%.</p>
          </div>
        </section>
        <section id="control" className="sf-control" aria-labelledby="control-title">
          <p className="sf-kicker">Wallet controls</p>
          <h2 id="control-title">You set the limits.</h2>
          <div className="sf-columns">
            <article><h3>Your passkey</h3><p>Create or recover your Altana wallet with a passkey. You approve the setup and keep control of the account.</p></article>
            <article><h3>Daily swap limits</h3><p>The guard checks each swap against your daily allowance and sends the output back to your wallet.</p></article>
            <article><h3>Revocable access</h3><p>Agent sessions last {RULES.sessionDays} days. You can stop the agent and revoke access earlier from the dashboard.</p></article>
          </div>
          <a className="sf-textLink" href="https://celoscan.io/address/0x78316fE341703DFCE5028Bb58fE02903AeB80116#code">View the guard contract on Celoscan</a>
        </section>
      </main>
      <footer className="sf-footer"><strong>Steadyfolio</strong><p>XAUt0 tracks the world gold price. It is not physical or local gold such as SJC. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. Portfolio values can fall. Returns are not guaranteed.</p></footer>
    </div>
  );
}
