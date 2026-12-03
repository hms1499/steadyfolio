import { afterEach, describe, expect, it, vi } from "vitest";
import { teamAlert } from "@/lib/notify/alert";
import { feeText, sessionInvalidMessage, tradeMessage } from "@/lib/notify/messages";

const TX = "0x" + "ab".repeat(32);

describe("tradeMessage", () => {
  const msg = tradeMessage({
    orders: [{ asset: "CELO", side: "sell", usd: 12.345 }, { asset: "XAUT0", side: "buy", usd: 7 }],
    reason: "drift", driftBps: 612, txHash: TX, feeUsd: 0.0123,
  });
  it("lists each order with USD to 2 decimals, drift %, fee and a celoscan link", () => {
    expect(msg).toContain("CELO");
    expect(msg).toContain("$12.35");
    expect(msg).toContain("gold (XAUt0)");
    expect(msg).toContain("$7.00");
    expect(msg).toContain("6.12%");
    expect(msg).toContain("$0.01");
    expect(msg).toContain(`https://celoscan.io/tx/${TX}`);
  });
  it("initial allocation has no drift line", () => {
    const m = tradeMessage({ orders: [{ asset: "CELO", side: "buy", usd: 10 }], reason: "initial", txHash: TX, feeUsd: 0 });
    expect(m).toMatch(/initial/i);
    expect(m).not.toContain("%");
  });
  it("says a sub-cent fee is under $0.01 instead of rounding it to $0.00", () => {
    expect(feeText(0.004)).toBe("under $0.01");
    expect(feeText(0)).toBe("under $0.01");
    expect(feeText(0.0123)).toBe("$0.01");
    expect(tradeMessage({ orders: [{ asset: "USDT", side: "buy", usd: 5 }], reason: "drift", txHash: TX, feeUsd: 0.004 })).toContain("Network fee: under $0.01");
  });
  it("never promises returns", () => {
    for (const m of [msg, sessionInvalidMessage()]) expect(m).not.toMatch(/guarantee|profit|returns?\b/i);
  });
});

describe("teamAlert", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it("no-op without env", async () => {
    vi.stubEnv("TEAM_TELEGRAM_BOT_TOKEN", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await teamAlert("x");
    expect(f).not.toHaveBeenCalled();
  });
  it("posts to Telegram sendMessage", async () => {
    vi.stubEnv("TEAM_TELEGRAM_BOT_TOKEN", "T");
    vi.stubEnv("TEAM_TELEGRAM_CHAT_ID", "42");
    const f = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", f);
    await teamAlert("hello");
    expect(f).toHaveBeenCalledWith("https://api.telegram.org/botT/sendMessage", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ chat_id: "42", text: "hello" });
  });
});
