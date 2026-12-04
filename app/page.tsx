import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatUnits } from "viem";
import { ASSETS, ONBOARDING_CELO, PRESETS, RULES, type PresetId } from "@/lib/config";
import { STEPS } from "./_components/steps";
import { TokenIcon } from "./_components/token-icon";
import ThemeToggle from "./_components/theme-toggle";
import { FORWARD } from "./_components/page-transition";
import LiveProof from "./_landing/live-proof";
import RebalanceDemo from "./_landing/rebalance-demo";
import HowItWorks from "./_landing/how-it-works";
import PixelText from "./_landing/pixel-text";
import "./_landing/landing.css";

const GUARD = "0xa01083B339638006178696C7318ef9E540E2b5D1";
const GUARD_URL = `https://celoscan.io/address/${GUARD}#code`;
const threshold = RULES.driftBps / 100;

const celo = formatUnits(ONBOARDING_CELO, 18);
const celoUsd = "about $1.20"; // same estimate as the deposit step (app/deposit/page.tsx)
// Titles come from the app's own step rail, so the page promises the order the visitor will meet.
const bodies = [
  "Face ID, Touch ID or Windows Hello creates your Altana wallet on Celo. No seed phrase to write down.",
  `At least ${RULES.minPortfolioUsd} USDT on the Celo network, plus ${celo} CELO (${celoUsd}) for the one-time setup fees.`,
  "Defensive, Balanced or Growth. Each sets a target weight for USDT, gold, BTC and ETH.",
  `Confirm twice with your passkey: once for a ${RULES.sessionDays}-day agent session, once for the guard and your daily swap limit.`,
];
const steps = STEPS.map((s, i) => ({ title: s.title, body: bodies[i] }));

const faq: [string, ReactNode][] = [
  ["Who holds my funds?", "You do. They sit in your own Altana passkey wallet on Celo. Steadyfolio never takes custody."],
  ["What exactly can the agent do?", "Ask the guard contract for one swap at a time between your portfolio assets. The guard checks your daily limits and sends the output back to your wallet. The agent cannot transfer, approve or change your limits."],
  ["How do I stop it?", `Pause the agent or revoke its session from your dashboard. Sessions also end on their own after ${RULES.sessionDays} days.`],
  ["How do I take my money out?", "Withdraw from the dashboard. Withdrawals from Steadyfolio pay out in USDT."],
  ["What does it cost?", <ul key="cost">
    <li><b>Setup, once:</b> about 17 CELO for two Altana registration fees. Bring {celo} CELO ({celoUsd}).</li>
    <li><b>Each rebalance:</b> a relay fee of about one cent, paid in USDT.</li>
    <li><b>Each swap:</b> the Uniswap pool fee, 0.3% on the gold pool. The guard refuses swaps priced far from the recent market price.</li>
  </ul>],
  ["Where do I get USDT and CELO on Celo?", "Buy both on an exchange that supports the Celo network, then withdraw them to your Steadyfolio wallet address and pick Celo as the network. USDT sent on another network does not reach your Celo wallet."],
  ["What if I lose my phone?", "Your passkey is the only key to your wallet. Keep it in a synced password manager such as iCloud Keychain or Google Password Manager, and you can sign in on a new device. A passkey that lived only on a lost device cannot be recovered."],
  ["Is it safe?", "Steadyfolio is an experimental hackathon project. The guard contract limits what the agent can do, but it has not been independently audited. Start with an amount you can afford to lose."],
  ["Is the gold real gold?", "No. XAUt0 tracks the world gold price; it is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge, and track the BTC and ETH prices."],
];

const GUARD_SHORT = `${GUARD.slice(0, 6)}…${GUARD.slice(-4)}`;
const presetNames: Record<PresetId, string> = { defensive: "Defensive", balanced: "Balanced", growth: "Growth" };
const assetNames = { USDT: "USDT", XAUT0: "Gold", WBTC: "BTC", WETH: "ETH", CELO: "CELO" } as const;
const ticker = ["Your passkey, your wallet", "The agent can only swap", "Daily limits you set", "Pause or revoke any time", "Live on Celo mainnet"];
const glance: [string, string][] = [
  ["Agent session", `${RULES.sessionDays} days, then it ends on its own`],
  ["Checks your mix", "At most once an hour"],
  ["Setup fees, once", `${celo} CELO (${celoUsd})`],
  ["Each rebalance", "A relay fee of about one cent, in USDT"],
];
// What the session key may do, as the guard enforces it. Keep in step with the FAQ and contracts/.
const guardRows: [string, "Allowed" | "Blocked", string][] = [
  ["Swap between USDT, gold, BTC and ETH", "Allowed", "Within your daily USDT limit and swap count, priced near the recent market price"],
  ["Send the swap output elsewhere", "Blocked", "The guard pays it back to your wallet only"],
  ["Transfer your tokens", "Blocked", "The session key cannot call it"],
  ["Approve new spenders", "Blocked", "The session key cannot call it"],
  ["Change your limits", "Blocked", "Only your passkey can"],
];

function Head({ id, n, label, title, accent, aside }: { id: string; n: string; label: string; title: string; accent: string; aside?: ReactNode }) {
  return (
    <div className="sf-head">
      <div>
        <span className="sf-label">{n} / {label}</span>
        <h2 id={id} className="sf-h2">{title}<br /><span>{accent}</span></h2>
      </div>
      {aside && <p className="sf-aside">{aside}</p>}
    </div>
  );
}

export default function Landing() {
  return (
    <div className="sf-page">
      <header className="sf-header sf-in" style={{ viewTransitionName: "site-header" }}>
        <a className="sf-brand" href="#top" aria-label="Steadyfolio home">
          <Image src="/steadyfolio-mark.svg" width={32} height={32} alt="" />STEADYFOLIO<span className="sf-sub">on Celo</span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#control">Wallet controls</a>
          <a href="#guard">Guard</a>
          <a href="#faq">Questions</a>
        </nav>
        <div className="sf-headRight"><ThemeToggle /><Link className="sf-primary sf-sm" href="/start" transitionTypes={FORWARD}>Open app</Link></div>
      </header>

      <main id="top">
        <section className="sf-hero sf-in" aria-labelledby="headline">
          <h1 id="headline">Steadyfolio</h1>
          <p className="sf-tagline">Pick your mix. <b>Stay steady.</b></p>
          <div className="sf-canvas">
            <RebalanceDemo />
          </div>
          <div className="sf-heroFoot">
            <p>Pick one of three mixes of USDT, gold, BTC and ETH. An agent rebalances your portfolio back to it, inside your own passkey wallet on Celo, and only through a guard contract that enforces your limits.</p>
            <div className="sf-actions">
              <a href="#how">How it works</a>
              <Link href="/start" className="sf-primary" transitionTypes={FORWARD}>Set up your wallet</Link>
            </div>
          </div>
        </section>

        <div className="sf-ticker" aria-hidden="true">
          <div>{[0, 1].map(k => ticker.map(t => <span key={`${k}${t}`}>{t}</span>))}</div>
        </div>
        <ul className="sf-sr">{ticker.map(t => <li key={t}>{t}</li>)}</ul>

        <section className="sf-glance sf-in" aria-labelledby="glance-title">
          <div>
            <span className="sf-label">00 / At a glance</span>
            <h2 id="glance-title" className="sf-h2">The agent<br />at a glance</h2>
            <p>You choose the mix and the limits once. After that the agent checks your portfolio and trades only when a holding drifts more than {threshold} percentage points from its target, or a quarter of the target if that is smaller.</p>
            <p><b>Your funds never leave your wallet.</b></p>
            <LiveProof />
          </div>
          <div>
            <p className="sf-label">Minimum to start, in USDT on Celo</p>
            <PixelText text={`$${RULES.minPortfolioUsd}`} />
            <table className="sf-mixes">
              <caption className="sf-sr">Target weight of each asset in each mix</caption>
              <thead><tr><th scope="col">Mix</th>{ASSETS.map(a => <th scope="col" key={a}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><TokenIcon asset={a} />{assetNames[a]}</span></th>)}</tr></thead>
              <tbody>
                {(Object.keys(PRESETS) as PresetId[]).map(id => (
                  <tr key={id}><th scope="row">{presetNames[id]}</th>{ASSETS.map(a => <td key={a}>{(PRESETS[id][a] ?? 0) / 100}%</td>)}</tr>
                ))}
              </tbody>
            </table>
            <p className="sf-note">Gold is XAUt0, which tracks the world gold price; it is not physical gold. BTC and ETH are WBTC and WETH on Celo.</p>
            <dl className="sf-facts">
              {glance.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
        </section>

        <section id="how" className="sf-section sf-in" aria-labelledby="how-title">
          <Head id="how-title" n="01" label="How it works" title="Four steps," accent="then it runs" aside="Set it up once with your passkey. The agent does the checking from then on." />
          <HowItWorks steps={steps} />
        </section>

        <section id="control" className="sf-section sf-in" aria-labelledby="control-title">
          <Head id="control-title" n="02" label="Wallet controls" title="Your money" accent="stays with you" aside="The agent gets one permission: ask the guard for a swap. The guard checks it against your rules before anything moves." />
          <div className="sf-flow">
            <div className="sf-node"><span>[ You ]</span><h3>Your passkey</h3><p>Signs the setup and owns the wallet. Nobody else can.</p></div>
            <div className="sf-node sf-link"><span>[ Holds your funds ]</span><h3>Your Altana wallet</h3><p>USDT, gold, BTC and ETH stay here between trades.</p></div>
            <div className="sf-node sf-link sf-guard"><span>[ Checks every swap ]</span><h3>RebalanceGuard</h3><p>An immutable contract that enforces your limits on chain.</p></div>
            <div className="sf-node sf-link"><span>[ Where the swap runs ]</span><h3>Uniswap pools on Celo</h3><p>The output goes straight back to your wallet.</p></div>
            <div className="sf-node sf-agent"><span>[ Steadyfolio agent ]</span><h3>A {RULES.sessionDays}-day session key</h3><p>Can call one function on the guard, and nothing else.</p></div>
          </div>
        </section>

        <section id="guard" className="sf-dark sf-in" aria-labelledby="guard-title">
          <Head id="guard-title" n="03" label="RebalanceGuard" title="One contract" accent="checks every swap" aside="Immutable, with its source verified on Celoscan. It has not been independently audited, so start with an amount you can afford to lose." />
          <div className="sf-term">
            <div className="sf-termBar"><span>celoscan.io/address/{GUARD_SHORT}</span><a href={GUARD_URL}>Read the contract ↗</a></div>
            <table>
              <caption className="sf-sr">What the agent&apos;s session key can and cannot do</caption>
              <thead><tr><th scope="col">Action</th><th scope="col">Agent</th><th scope="col">Rule</th></tr></thead>
              <tbody>
                {guardRows.map(([action, verdict, rule]) => (
                  <tr key={action}><th scope="row">{action}</th><td data-verdict={verdict}>{verdict}</td><td>{rule}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="sf-termFoot">Session key permission: rebalanceSwap() on {GUARD_SHORT}, for {RULES.sessionDays} days. Revoke it any time from your dashboard.</p>
          </div>
        </section>

        <section id="faq" className="sf-faqWrap sf-section sf-in" aria-labelledby="faq-title">
          <div className="sf-head">
            <div>
              <span className="sf-label">04 / Questions</span>
              <h2 id="faq-title" className="sf-h2">Questions?<br /><span>Start here</span></h2>
            </div>
          </div>
          <div className="sf-faq">
            {faq.map(([q, a], i) => <details key={q} open={i === 0}><summary>{q}</summary>{typeof a === "string" ? <p>{a}</p> : a}</details>)}
          </div>
        </section>
      </main>

      <section className="sf-cta sf-in" aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title" className="sf-h2">Pick your mix<br /><span>once</span></h2>
          <p>Experimental and unaudited, so start small. Revoke any time. Portfolio values can fall; returns are not guaranteed.</p>
        </div>
        <Link href="/start" className="sf-primary" transitionTypes={FORWARD}>Set up your wallet</Link>
      </section>
      <footer className="sf-footer sf-in">
        <a className="sf-brand" href="#top"><Image src="/steadyfolio-mark.svg" width={28} height={28} alt="" />STEADYFOLIO</a>
        <div>
          <nav aria-label="Footer"><Link href="/start">Open app</Link><a href={GUARD_URL}>Guard contract</a><a href="/agent-registration.json">Agent registration</a></nav>
          <p>XAUt0 tracks the world gold price; it is not physical gold. BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. Portfolio values can fall. Returns are not guaranteed.</p>
        </div>
      </footer>
    </div>
  );
}
