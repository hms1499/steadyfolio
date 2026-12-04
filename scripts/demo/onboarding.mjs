// Stage for the demo video's onboarding segment (docs/demo-video-plan.md): the production pages /start → /deposit →
// /plan → /approve with a sample wallet and sample balances. It never signs or sends anything: every non-GET request,
// every cross-origin request (Altana relay, RPC) and every API other than the two mocked ones is aborted.
//
//   npx -y -p playwright-core@1.55.0 node scripts/demo/onboarding.mjs            plays the segment by itself
//   npx -y -p playwright-core@1.55.0 node scripts/demo/onboarding.mjs --manual   opens /deposit, you click through
//
// Uses the installed Google Chrome. Record the window with Cmd+Shift+5; keep your own pointer outside it in auto mode.
// Env: BASE (default production), HEADLESS=1 and SHOTS=<dir> for a check run without a window.
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { delimiter, join } from "node:path";

// npx -p puts the package's node_modules/.bin on PATH, not on the import path.
const bin = process.env.PATH.split(delimiter).find(p => existsSync(join(p, "..", "playwright-core")));
if (!bin) throw new Error("Run through: npx -y -p playwright-core@1.55.0 node scripts/demo/onboarding.mjs");
const { chromium } = createRequire(join(bin, "..", "noop.js"))("playwright-core");

const BASE = process.env.BASE ?? "https://steadyfolio.vercel.app";
const MANUAL = process.argv.includes("--manual");
const SHOTS = process.env.SHOTS;
// Sample wallet: the video shows "Sample balances" over this segment.
const WALLET = "0x5a3e9c1d7b2f4e6a8c0d1e3f5a7b9c2d4e6f8a1b";
const PROOF_WALLET = "0x45a0b495e0b8904C54caB9Ea4bfad551513eA686"; // only its live prices are reused

// Live TWAP prices from the public holdings API, so the plan preview shows today's numbers.
const live = await (await fetch(`${BASE}/api/holdings?wallet=${PROOF_WALLET}`)).json();
if (!live.prices) throw new Error("Could not read live prices: " + JSON.stringify(live));
const USDT = 50, CELO = 20; // deposit gate: ≥ $30 and ≥ 19 CELO
const body = funded => ({
  holdings: funded ? { USDT: String(USDT * 1e6), CELO: (BigInt(CELO) * 10n ** 18n).toString() } : {},
  prices: live.prices,
  totalUsd: funded ? USDT + (CELO - 10) * live.prices.CELO : 0, // 10 CELO is kept aside, as in investable()
  minTradeUsd: live.minTradeUsd,
});
let fundedAt = Infinity;

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADLESS === "1" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "light" });
const blocked = [];
await context.route("**/*", route => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname === "/api/holdings") return route.fulfill({ json: body(Date.now() >= fundedAt) });
  if (url.pathname === "/api/session-key/recovery" && req.method() === "GET") return route.fulfill({ json: { status: "none" } });
  if (url.origin !== new URL(BASE).origin || req.method() !== "GET" || url.pathname.startsWith("/api/")) {
    blocked.push(`${req.method()} ${url.origin}${url.pathname}`);
    return route.abort();
  }
  return route.continue();
});
// A visible pointer that follows Playwright's mouse, kept across full page loads.
if (!MANUAL) await context.addInitScript(() => addEventListener("DOMContentLoaded", () => {
  const c = document.createElement("div");
  const [x, y] = JSON.parse(sessionStorage.getItem("demo.pointer") ?? "[720,450]");
  c.style.cssText = `position:fixed;z-index:2147483647;left:${x}px;top:${y}px;width:20px;height:20px;margin:-10px 0 0 -10px;
    border-radius:50%;background:rgba(40,40,40,.35);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.25);
    pointer-events:none;transition:transform .12s`;
  document.body.append(c);
  addEventListener("mousemove", e => {
    c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px";
    sessionStorage.setItem("demo.pointer", JSON.stringify([e.clientX, e.clientY]));
  }, true);
  addEventListener("mousedown", () => { c.style.transform = "scale(.7)"; }, true);
  addEventListener("mouseup", () => { c.style.transform = ""; }, true);
}));

const page = await context.newPage();
const pause = ms => page.waitForTimeout(ms);
const pointer = { x: 720, y: 450 };
let shot = 0;
async function snap(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${String(++shot).padStart(2, "0")}-${name}.png`) });
}
async function moveTo(locator) {
  await locator.evaluate(el => el.scrollIntoView({ behavior: "smooth", block: "center" }));
  await pause(900);
  const b = await locator.boundingBox();
  pointer.x = b.x + b.width / 2; pointer.y = b.y + b.height / 2;
  await page.mouse.move(pointer.x, pointer.y, { steps: 35 });
  await pause(350);
}
async function click(locator) {
  await moveTo(locator);
  await page.mouse.down(); await pause(90); await page.mouse.up();
}
async function scrollBy(px) {
  for (let i = 0; i < px / 20; i++) { await page.mouse.wheel(0, 20); await pause(16); }
}
const storeWallet = () => page.evaluate(w => {
  const entry = { address: w, credential: { id: "demo-sample", publicKey: "0x" } };
  localStorage.setItem("steadyfolio.wallet", JSON.stringify(entry));
  localStorage.setItem("steadyfolio.wallets", JSON.stringify([entry]));
  localStorage.removeItem("steadyfolio.preset");
}, WALLET);

if (MANUAL) {
  await page.goto(`${BASE}/start`);
  await storeWallet();
  fundedAt = Date.now();
  await page.goto(`${BASE}/deposit`);
  console.log("Manual mode: balances are funded. Click through /deposit → /plan → /approve, but stop before Grant access.");
} else {
  // 1. /start for a new visitor; the passkey step itself is cut in the edit.
  await page.goto(`${BASE}/start`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.mouse.move(pointer.x, pointer.y);
  await pause(2500);
  await moveTo(page.getByRole("button", { name: /Create wallet/i }));
  await snap("start");
  await pause(1500);

  // 2. /deposit: the balance arrives on the page's next 10 s poll.
  await storeWallet();
  fundedAt = Date.now() + 4000;
  await page.goto(`${BASE}/deposit`);
  await pause(1500);
  await moveTo(page.getByText("Onchain balance"));
  await snap("deposit-waiting");
  await page.getByText("OK", { exact: true }).nth(1).waitFor({ timeout: 20_000 });
  await pause(1500);
  await snap("deposit-ok");
  await click(page.getByRole("button", { name: /Continue/ }));

  // 3. /plan: pick Balanced, read the first-rebalance preview.
  const balanced = page.getByRole("radio", { name: /Balanced/ });
  await balanced.waitFor();
  await pause(2000);
  await click(balanced);
  await pause(1200);
  await snap("plan-picked");
  await moveTo(page.locator(".preview"));
  await pause(5000);
  await snap("plan-preview");
  await click(page.getByRole("button", { name: /Continue with Balanced/ }));

  // 4. /approve: what the agent can and cannot do; the segment ends on Grant access, never clicked.
  await page.getByRole("heading", { name: "What can the agent do?" }).waitFor();
  await pause(3000);
  await snap("approve-top");
  await scrollBy(400);
  await pause(2500);
  await moveTo(page.getByRole("button", { name: /Grant access/ }));
  await pause(2000);
  await snap("approve-grant");
  console.log("Segment done. Stop the recording; Ctrl+C closes the browser.");
}
console.log("Blocked so far (should list no signing or relay calls you expected to happen):", blocked.length ? blocked : "none");
if (process.env.HEADLESS === "1") await browser.close();
else process.on("SIGINT", async () => { console.log("Blocked:", blocked); await browser.close(); process.exit(0); });
