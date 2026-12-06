import { describe, expect, it, vi } from "vitest";
import { parseUnits } from "viem";
import { celoNeeds, toCeloFees } from "@/lib/rebalance/fees";
import { activityFeed, allowanceText, checkStatus, floorCents, waitingLine, fmtToken, legText, resetText, when, moveBlocker, accessNotice, checkedText, daysLeft, driftText, groupTrades, holdingChip, nextCheck, parseAmount, reviewExpired, statusLine, whyText, type Portfolio, type Trade } from "@/app/dashboard/summary";

const NOW = Date.parse("2026-12-01T14:00:00Z");
const trade = (p: Partial<Trade>): Trade => ({
  id: "t", txHash: "0xaa", asset: "XAUT0", side: "buy", amountIn: "0", amountOut: null, usd: 8, feeUsd: null, reason: "initial", status: "ok", error: null,
  createdAt: "2026-12-01T13:37:00Z", ...p,
});
const base = (p: Partial<Portfolio> = {}): Portfolio => ({
  wallet: "0x00000000000000000000000000000000000000a1",
  portfolio: { id: "p", preset: "balanced", status: "active", lastRebalanceAt: "2026-12-01T13:37:00Z", lastCheckedAt: null },
  holdings: { USDT: "14705309", XAUT0: "2263", CELO: "141547831723340368251" }, prices: { USDT: 1, XAUT0: 4000, CELO: 0.3 },
  totalUsd: 31.28, weights: { USDT: 4000, XAUT0: 3000, CELO: 3000 }, targets: { USDT: 4000, XAUT0: 3000, CELO: 3000 },
  trades: [trade({})], notifications: [],
  session: { address: "0xs", publicKey: null, status: "active", expiresAt: "2026-12-31T13:53:31Z" },
  limits: { remainingNotionalUsd: 16.18, swapsLeft: 24, limitsSet: true, dailyNotionalUsd: 16.18, maxSwaps: 24 }, needsLimitUpdate: false, guard: null,
  approvals: null, feesUsd: 0, nextCheckAt: "2026-12-01T14:15:00Z",
  next: "in_band", minTradeUsd: 2, gaps: [], legacy: false, celoFees: toCeloFees(celoNeeds(11n * 10n ** 18n)), ...p,
});
const drifted = { USDT: 4701, XAUT0: 2639, CELO: 2660 };

describe("statusLine", () => {
  it("is calm when the mix is within the drift band", () => {
    expect(statusLine(base(), NOW)).toEqual({ tone: "ok", text: "On target. The agent checks every 15 minutes and trades only when a holding leaves its band." });
  });
  it("explains a used daily limit instead of showing an error", () => {
    const s = statusLine(base({ weights: drifted, next: "no_notional_left", limits: { remainingNotionalUsd: 0, swapsLeft: 22, limitsSet: true, dailyNotionalUsd: 16.18, maxSwaps: 24 } }), NOW);
    expect(s.tone).toBe("ok");
    expect(s.text).toMatch(/^Today's trading limit is used\. The agent continues toward your Balanced mix after it resets in \d+ h( \d+ min)? \(00:00 UTC\)\.$/);
  });
  it("explains the pause between rebalances", () => {
    const s = statusLine(base({ weights: drifted, next: "cooldown" }), NOW);
    expect(s.text).toMatch(/^Rebalanced at .+\. The agent waits 1 hour between rebalances/);
  });
  it("says the next check will trade once the pause is over", () => {
    expect(statusLine(base({ weights: drifted, next: "drift" }), NOW + 2 * 3600_000).text).toMatch(/^Off target\. The agent rebalances on its next check/);
    const fresh = base({ weights: { USDT: 10000 }, trades: [], portfolio: { id: "p", preset: "growth", status: "active", lastRebalanceAt: null, lastCheckedAt: null }, next: "initial" });
    expect(statusLine(fresh, NOW).text).toMatch(/^Starting\. The agent buys your Growth mix on its next check/);
  });
  it("asks a v1 wallet to move to the BTC/ETH mix before anything else but a pending trade", () => {
    expect(statusLine(base({ legacy: true }), NOW)).toEqual({ tone: "wait", text: "A new mix with BTC and ETH is available. Move to it to keep the agent trading." });
    expect(statusLine(base({ legacy: true, trades: [trade({ status: "pending" })] }), NOW).text).toMatch(/^Confirming a trade/);
    // Resume cannot help a v1 wallet: only Move does.
    expect(statusLine(base({ legacy: true, portfolio: { id: "p", preset: "balanced", status: "paused", lastRebalanceAt: null, lastCheckedAt: null } }), NOW).text).toMatch(/^A new mix/);
  });
  it("says when the gaps are too small to be worth a trade", () => {
    const s = statusLine(base({ weights: drifted, next: "orders_too_small", minTradeUsd: 2 }), NOW + 2 * 3600_000);
    expect(s).toEqual({ tone: "ok", text: expect.stringMatching(/^Close to target\. Each trade would be under \$2\.00/) });
  });
  it("a running portfolio under $30 keeps going down to the running floor; a new one waits for $30", () => {
    expect(statusLine(base({ totalUsd: 25 }), NOW).text).toMatch(/^On target\./);
    expect(statusLine(base({ totalUsd: 19, weights: drifted }), NOW).text).toMatch(/^Waiting for funds\. .*at least \$20/);
    const fresh = base({ totalUsd: 25, trades: [], portfolio: { id: "p", preset: "balanced", status: "active", lastRebalanceAt: null, lastCheckedAt: null } });
    expect(statusLine(fresh, NOW).text).toMatch(/^Waiting for funds\. .*at least \$30/);
  });
  it("puts a pending trade, a pause, a stop and a small portfolio first", () => {
    expect(statusLine(base({ weights: drifted, trades: [trade({ status: "pending" })] }), NOW).text).toMatch(/^Confirming a trade on Celo/);
    expect(statusLine(base({ totalUsd: 12, weights: drifted }), NOW).text).toMatch(/^Waiting for funds\. .*at least \$20/);
    expect(statusLine(base({ portfolio: { id: "p", preset: "balanced", status: "paused", lastRebalanceAt: null, lastCheckedAt: null } }), NOW))
      .toEqual({ tone: "wait", text: expect.stringMatching(/^Paused\./) });
    const revoked = { id: "p", preset: "balanced", status: "revoked" as const, lastRebalanceAt: null, lastCheckedAt: null };
    expect(statusLine(base({ session: null, portfolio: revoked }), NOW)).toEqual({ tone: "stop", text: expect.stringMatching(/^Stopped\. .*funds stay in your wallet\.$/) });
  });
  it("an ended session on a live portfolio is not a stop: the guard still holds its permissions", () => {
    const ended = { tone: "stop", text: "Access ended, so the agent is not trading. Grant access again to resume, or stop for good to remove the guard's permissions." };
    expect(statusLine(base({ session: null }), NOW)).toEqual(ended);
    expect(statusLine(base({ session: null, portfolio: { id: "p", preset: "balanced", status: "paused", lastRebalanceAt: null, lastCheckedAt: null } }), NOW)).toEqual(ended);
    expect(statusLine(base({ session: null, legacy: true }), NOW).text).toMatch(/^A new mix/); // only Move helps a v1 wallet
  });
});

describe("driftText", () => {
  it("says within range inside the 5/25 band, over/under in percentage points and dollars outside it", () => {
    expect(driftText(701, 2500, 100)).toBe("7.0 pts over ($7.01)"); // band of a 25% target: 5 points
    expect(driftText(-361, 1000, 100)).toBe("3.6 pts under ($3.61)"); // band of a 10% target: 2.5 points
    expect(driftText(110, 2500, 100)).toBe("within range");
    expect(driftText(-500, 2500, 100)).toBe("within range"); // the edge itself is in band
  });
});

describe("holdingChip", () => {
  it("says what the next check does to a holding outside its band", () => {
    expect(holdingChip("WBTC", 3700, 3000, 100, true, "drift")).toEqual({ text: "7.0 pts over ($7.00) · sells next", next: true });
    expect(holdingChip("WETH", 1200, 2000, 100, true, "cooldown")).toEqual({ text: "8.0 pts under ($8.00) · buys next", next: true });
  });
  it("never says USDT is sold: the agent spends it on buys or refills it from sells", () => {
    expect(holdingChip("USDT", 3040, 2500, 35.2, true, "drift")).toEqual({ text: "5.4 pts over ($1.90) · spends next", next: true });
    expect(holdingChip("USDT", 1900, 2500, 100, true, "drift")).toEqual({ text: "6.0 pts under ($6.00) · refills next", next: true });
  });
  it("promises no trade when every order is too small, the agent is not acting, or the holding is in band", () => {
    expect(holdingChip("USDT", 3040, 2500, 35.2, true, "orders_too_small")).toEqual({ text: "5.4 pts over ($1.90)", next: false });
    expect(holdingChip("USDT", 3040, 2500, 35.2, false, "drift")).toEqual({ text: "5.4 pts over ($1.90)", next: false });
    expect(holdingChip("WBTC", 2710, 3000, 35.2, true, "drift")).toEqual({ text: "within range", next: false });
  });
});

describe("groupTrades", () => {
  it("merges the legs of one transaction and counts its fee once", () => {
    const groups = groupTrades([
      trade({ id: "a", usd: 8.25, feeUsd: 0.0059 }), trade({ id: "b", asset: "CELO", usd: 7.93 }),
      trade({ id: "c", txHash: null, status: "failed", error: "price moved", reason: "drift" }),
    ]);
    expect(groups.map(g => [g.legs.length, g.feeUsd, g.status, g.initial])).toEqual([[2, 0.0059, "ok", true], [1, null, "failed", false]]);
  });
});

describe("access", () => {
  it("counts whole days left and warns only in the last week", () => {
    const s = base().session!;
    expect(daysLeft(s.expiresAt, NOW)).toBe(30);
    expect(accessNotice(base(), NOW)).toBeNull();
    const late = NOW + 26 * 86400_000;
    expect(daysLeft(s.expiresAt, late)).toBe(4);
    expect(accessNotice(base(), late)).toMatch(/^Agent access ends in 4 days\. Renewing costs about 11\.0 CELO in fees, so keep about 13\.2 CELO in your wallet \(you have 141\.5 CELO\)\.$/);
    expect(accessNotice(base({ holdings: { CELO: "3000000000000000000" } }), late)).toMatch(/Deposit about 10\.2 CELO first\.$/);
    expect(accessNotice(base({ celoFees: null }), late)).toMatch(/^Agent access ends in 4 days\. Renewing pays Altana's \$0\.50 registration fee in CELO \(you have 141\.5 CELO\)\.$/);
  });
});

describe("whyText", () => {
  const g = (legs: Partial<Trade>[]) => groupTrades(legs.map((l, i) => trade({ id: String(i), reason: "drift", ...l })))[0];
  // No target percentage: the mix may have changed since, and today's targets would misstate an old trade.
  it("names the holdings that left their band", () => {
    expect(whyText(g([{ asset: "XAUT0", side: "sell" }, { asset: "USDT", side: "buy" }])))
      .toBe("Gold was over its target, USDT under its target.");
  });
  it("explains CELO sales and the first allocation", () => {
    expect(whyText(g([{ asset: "CELO", side: "sell" }, { asset: "WBTC", side: "buy" }])))
      .toBe("Bitcoin was under its target. Sold CELO above the amount kept for renewal fees.");
    expect(whyText(g([{ reason: "initial" }]))).toBe("Bought your target mix.");
  });
});

describe("checkedText", () => {
  it("says how long ago the agent last looked", () => {
    expect(checkedText(null, NOW)).toBe("Not checked yet");
    expect(checkedText("2026-12-01T13:58:30Z", NOW)).toBe("Checked 1 min ago");
    expect(checkedText("2026-12-01T13:59:40Z", NOW)).toBe("Checked just now");
  });
});

describe("moveBlocker", () => {
  const celo = (n: number) => BigInt(n) * 10n ** 18n;
  it("asks for the same CELO the setup gate needs, so a mover is never stopped at /deposit after revoking", () => {
    const needs = celoNeeds(11n * 10n ** 18n);
    expect(moveBlocker(celo(141), needs)).toBeNull();
    expect(moveBlocker(celo(27), needs)).toBeNull();
    // 2% over the setup gate: a fee that rises between this read and /approve's must not strand a revoked mover.
    expect(moveBlocker(parseUnits("26.5", 18), needs)).not.toBeNull();
    expect(moveBlocker(celo(12), needs)).toBe("Moving runs the setup again, which needs about 27.0 CELO in your wallet (about 22.0 CELO pays Altana's two registration fees; the rest stays). Deposit about 15.0 CELO first.");
    expect(moveBlocker(celo(141), null)).toBe("Couldn't read Altana's fee. Try again in a moment.");
  });
});

describe("allowanceText", () => {
  const l = { remainingNotionalUsd: 14.38, dailyNotionalUsd: 16.18, swapsLeft: 22, maxSwaps: 24, limitsSet: true };
  it("says how much of the daily limit is used", () => {
    const a = allowanceText(l)!;
    expect(a.text).toBe("$1.80 of $16.18 used · 22 of 24 swaps left");
    expect(a.usedShare).toBeCloseTo(1.8 / 16.18);
  });
  it("is null without limits", () => {
    expect(allowanceText({ ...l, limitsSet: false })).toBeNull();
    expect(allowanceText({ ...l, dailyNotionalUsd: 0 })).toBeNull();
  });
});

describe("when", () => {
  it("shows the time zone offset", () => {
    expect(when("2026-12-30T14:16:00Z")).toMatch(/^Dec \d+, \d\d:\d\d [AP]M GMT/);
  });
  it("says never for no time", () => expect(when(null)).toBe("never"));
  it("falls back to no zone when the browser rejects the zone option", () => {
    const real = Date.prototype.toLocaleString;
    const spy = vi.spyOn(Date.prototype, "toLocaleString").mockImplementation(function (this: Date, l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) {
      if (o?.timeZoneName) throw new RangeError("timeZoneName");
      return real.call(this, l, o);
    });
    try { expect(when("2026-12-30T14:16:00Z")).toMatch(/^Dec \d+, \d\d:\d\d [AP]M$/); } finally { spy.mockRestore(); }
  });
});

describe("resetText", () => {
  it("counts hours and minutes to 00:00 UTC", () => {
    expect(resetText(Date.parse("2026-12-01T18:48:00Z"))).toBe("in 5 h 12 min (00:00 UTC)");
  });
  it("drops zero minutes", () => {
    expect(resetText(Date.parse("2026-12-01T14:00:00Z"))).toBe("in 10 h (00:00 UTC)");
  });
  it("shows minutes only in the last hour", () => {
    expect(resetText(Date.parse("2026-12-01T23:48:00Z"))).toBe("in 12 min (00:00 UTC)");
  });
});

describe("statusLine when paused", () => {
  const paused = (p: Partial<Portfolio> = {}) => base({ portfolio: { ...base().portfolio, status: "paused" }, ...p });
  it("says access keeps running out while paused", () => {
    expect(statusLine(paused(), NOW).text).toBe("Paused. The agent is not trading until you resume it. Access still ends on Dec 31; pausing doesn't extend it.");
  });
});

describe("checkStatus", () => {
  const at = (lastCheckedAt: string, nextCheckAt: string, p: Partial<Portfolio> = {}) =>
    base({ portfolio: { ...base().portfolio, lastCheckedAt }, nextCheckAt, ...p });
  it("shows the last and next check", () => {
    const c = checkStatus(at("2026-12-01T13:50:00Z", "2026-12-01T14:05:00Z"), NOW);
    expect(c.text).toMatch(/^Checked 10 min ago · next by \d\d:\d\d [AP]M$/);
    expect(c.late).toBeNull();
  });
  it("is not late during the cooldown after a rebalance", () => {
    expect(checkStatus(at("2026-12-01T13:10:00Z", "2026-12-01T14:20:00Z"), NOW).late).toBeNull();
  });
  it("warns once checks are more than 30 min overdue", () => {
    expect(checkStatus(at("2026-12-01T13:05:00Z", "2026-12-01T13:20:00Z"), NOW).late)
      .toMatch(/^The agent hasn't checked your portfolio since .+\. Your funds are safe in your wallet; it trades again when checks resume\.$/);
  });
  it("is not late while a trade is confirming", () => {
    expect(checkStatus(at("2026-12-01T13:05:00Z", "2026-12-01T13:20:00Z", { trades: [trade({ status: "pending" })] }), NOW).late).toBeNull();
  });
  it("is not late when paused", () => {
    const d = at("2026-12-01T13:05:00Z", "2026-12-01T13:20:00Z");
    expect(checkStatus({ ...d, portfolio: { ...d.portfolio, status: "paused" } }, NOW).late).toBeNull();
  });
});

describe("fmtToken", () => {
  it("keeps tiny amounts readable", () => expect(fmtToken(1n, "WBTC")).toBe("0.00000001"));
  it("shows USDT with cents", () => expect(fmtToken(1_800_000n, "USDT")).toBe("1.80"));
});

describe("legText", () => {
  it("shows what a sell gave and got", () => {
    expect(legText(trade({ side: "sell", asset: "XAUT0", amountIn: "470", amountOut: "1800000", usd: 1.8 }))).toBe("Sold 0.00047 Gold (XAUt0) for 1.80 USDT");
  });
  it("shows what a buy paid and got", () => {
    expect(legText(trade({ side: "buy", asset: "WBTC", amountIn: "1800000", amountOut: "720", usd: 1.8 }))).toBe("Bought 0.0000072 Bitcoin (WBTC) for 1.80 USDT");
  });
  it("has no ticker suffix for CELO", () => {
    expect(legText(trade({ side: "sell", asset: "CELO", amountIn: "2400000000000000000", amountOut: "1200000", usd: 1.2 }))).toBe("Sold 2.4 CELO for 1.20 USDT");
  });
  it("keeps the USD wording when a row has no amounts at all", () => {
    expect(legText(trade({ side: "buy", asset: "XAUT0", amountIn: undefined as never, amountOut: undefined as never, usd: 8 }))).toBe("Bought $8.00 of Gold");
  });
  it("keeps the USD wording when the amount out is unknown", () => {
    expect(legText(trade({ side: "sell", asset: "XAUT0", amountIn: "470", amountOut: null, usd: 1.8 }))).toBe("Sold $1.80 of Gold");
  });
});

describe("withdraw maximum copy", () => {
  const at = Date.parse("2026-12-04T18:48:00Z");
  it("floorCents never rounds up past the maximum", () => {
    expect(floorCents(30.8199)).toBe(30.81);
    expect(floorCents(30.81)).toBe(30.81);
    expect(floorCents(0)).toBe(0);
  });
  it("waitingLine explains each reason", () => {
    expect(waitingLine({ asset: "WBTC", usd: 6.86, reason: "price_gap" }, at)).toBe(
      "Bitcoin ($6.86) can't be sold right now: its pool price is more than 0.5% below the market price. Try again later, or send it as WBTC.");
    expect(waitingLine({ asset: "CELO", usd: 0.25, reason: "below_guard_min" }, at)).toBe("CELO ($0.25) is under the guard's $1 minimum per sale.");
    expect(waitingLine({ asset: "XAUT0", usd: 7.5, reason: "daily_limit" }, at)).toBe("$7.50 is over today's trade allowance. It resets in 5 h 12 min (00:00 UTC).");
    expect(waitingLine({ asset: "WETH", usd: 5, reason: "no_swaps" }, at)).toBe("No swaps left today. They reset in 5 h 12 min (00:00 UTC).");
    expect(waitingLine({ usd: 55.5, reason: "no_limits" }, at)).toBe("$55.50 can't be sold: the guard has no trade limits for this wallet. Renew access to set them.");
  });
});

describe("activity feed", () => {
  it("failed and confirming legs never say a trade happened", () => {
    expect(legText(trade({ side: "buy", asset: "XAUT0", amountIn: "8000000", amountOut: null, usd: 8, status: "failed" }))).toBe("Tried to buy $8.00 of Gold");
    expect(legText(trade({ side: "sell", asset: "WBTC", amountIn: "720", amountOut: "1800000", usd: 1.8, status: "failed" }))).toBe("Tried to sell $1.80 of Bitcoin");
    expect(legText(trade({ side: "buy", asset: "WETH", amountIn: "4800000", amountOut: null, usd: 4.8, status: "pending" }))).toBe("Buying $4.80 of Ether");
  });
  it("notices and rebalances are listed newest first", () => {
    const groups = groupTrades([trade({ id: "new", txHash: "0x1", createdAt: "2026-12-04T03:00:00Z" }), trade({ id: "old", txHash: "0x2", createdAt: "2026-12-01T03:00:00Z" })]);
    const feed = activityFeed([{ id: "n", body: "hi", createdAt: "2026-12-02T03:00:00Z" }], groups);
    expect(feed.map((f) => f.id)).toEqual(["new", "n", "old"]);
    expect(feed[1].kind).toBe("notice");
  });
});

describe("reviewExpired", () => {
  const T = 1_800_000_000_000;
  it("refuses a reviewed withdrawal whose sells expire within 30 s; a USDT-only plan has no deadline", () => {
    expect(reviewExpired([String(T / 1000 + 600)], T)).toBe(false);
    expect(reviewExpired([String(T / 1000 + 600), String(T / 1000 + 20)], T)).toBe(true);
    expect(reviewExpired([String(T / 1000 - 1)], T)).toBe(true);
    expect(reviewExpired([], T)).toBe(false);
  });
});

describe("parseAmount", () => {
  it("reads plain decimal input in the token's units", () => {
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(parseAmount(".5", 6)).toBe(500_000n);
    expect(parseAmount("2", 18)).toBe(2n * 10n ** 18n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
  });
  it("rejects what parseUnits would round or misread, so the amount shown is the amount sent", () => {
    for (const bad of ["", ".", "-1", "1e-7", "1,5", "abc"]) expect(parseAmount(bad, 6)).toBeNull();
    expect(parseAmount("0.0000005", 6)).toBeNull(); // 7 decimals on a 6-decimal token
  });
});

describe("nextCheck", () => {
  const gaps = [{ asset: "WBTC" as const, side: "buy" as const, usd: 4.6 }, { asset: "WETH" as const, side: "buy" as const, usd: 2.4 }, { asset: "XAUT0" as const, side: "buy" as const, usd: 0.7 }];
  const small = gaps.map((g) => ({ ...g, usd: g.usd / 4 }));
  it("explains a skip: every gap, and the largest against the size a trade needs", () => {
    expect(nextCheck(base({ next: "orders_too_small", gaps: small }), NOW)).toEqual({
      when: "No trade on the next check",
      orders: small.map((g) => ({ ...g, waits: true })),
      meter: { largest: 1.15, min: 2 },
    });
  });
  it("lists what the next check trades, and which gaps wait under the minimum", () => {
    const n = nextCheck(base({ next: "drift", gaps }), NOW)!;
    expect([n.when, n.meter, n.orders.map((o) => o.waits)]).toEqual(["On the next check", null, [false, false, true]]);
    expect(nextCheck(base({ next: "cooldown", gaps }), NOW)!.when).toBe("After the 1-hour pause between rebalances");
    expect(nextCheck(base({ next: "no_notional_left", gaps }), NOW)!.when).toMatch(/^After the daily limit resets /);
  });
  it("says nothing on target, when not running, or while a trade confirms", () => {
    expect(nextCheck(base({ next: "in_band", gaps }), NOW)).toBeNull();
    expect(nextCheck(base({ next: "drift", gaps: [] }), NOW)).toBeNull();
    expect(nextCheck(base({ next: "drift", gaps, session: null }), NOW)).toBeNull();
    expect(nextCheck(base({ next: "drift", gaps, trades: [trade({ status: "pending" })] }), NOW)).toBeNull();
  });
});
