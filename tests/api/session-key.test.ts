import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { readAuthWallet } from "@/lib/auth";
import { sessionKeyId } from "@/lib/chain/reads";
import { PRESETS } from "@/lib/config";
import { unseal } from "@/lib/crypto/sealed";
import * as s from "@/lib/db/schema";
import { freshDb } from "./pglite";

const state = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock("@/lib/db/client", () => ({ getRepo: () => state.repo }));
vi.mock("@/lib/chain/reads", async (orig) => ({
  ...(await orig<typeof import("@/lib/chain/reads")>()),
  readHoldings: vi.fn(async () => ({ USDT: 100_000_000n, XAUT0: 0n, CELO: 2n * 10n ** 18n })),
  readTwapPrices: vi.fn(async () => ({ USDT: 1, XAUT0: 3000, WBTC: 100000, WETH: 3000, CELO: 0.5 })),
  isSessionValid: vi.fn(async () => true),
  readRegistrationFee: vi.fn(async () => 5n * 10n ** 18n), // fee 5 CELO → reserve at the 10 CELO floor
}));

vi.mock("@/lib/chain/setup", () => ({
  readGrant: vi.fn(async () => "valid"),
  atLatestBlock: (read: (block: bigint) => Promise<unknown>) => read(100n),
  readSetupState: vi.fn(async () => ({ grant: "valid", missingApprovals: [], approvedTokens: [], limitsMatch: true, expired: false, v1ApprovedTokens: [] })),
}));
vi.mock("@/lib/chain/client", () => ({ publicClient: { getBlockNumber: async () => 100n } }));

const { isSessionValid, readHoldings, readRegistrationFee } = await import("@/lib/chain/reads");
const { POST: create } = await import("@/app/api/session-key/route");
const { POST: activate } = await import("@/app/api/session-key/activate/route");

const KEY = Buffer.alloc(32, 7).toString("base64");
const AUTH = "a".repeat(32);
const W = "0x1111111111111111111111111111111111111111" as const;
let ipN = 0;
const post = (url: string, body: unknown, ip = `10.0.0.${++ipN}`) =>
  new Request(`http://x${url}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

let db: Awaited<ReturnType<typeof freshDb>>["db"];
beforeEach(async () => {
  const r = await freshDb();
  db = r.db;
  state.repo = r.repo;
  vi.stubEnv("SESSION_ENC_KEY", KEY);
  vi.stubEnv("AUTH_SECRET", AUTH);
  vi.stubEnv("GUARD_ADDRESS", "0x00000000000000000000000000000000000000aa");
  vi.mocked(isSessionValid).mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

async function newKey(wallet: `0x${string}` = W) {
  const res = await create(post("/api/session-key", { wallet }));
  return { res, body: await res.json() };
}

describe("POST /api/session-key", () => {
  it("returns the public address only, never the secret; the stored secret unseals to that address", async () => {
    const { res, body } = await newKey();
    expect(res.status).toBe(200);
    expect(JSON.stringify(body)).not.toMatch(/(^|[^0-9a-fA-F])(0x)?[0-9a-fA-F]{64}($|[^0-9a-fA-F])/);
    expect(Object.keys(body).sort()).toEqual(["caps", "expiry", "guard", "maxNotionalPerDayUsdt", "sessionAddress", "sessionPublicKey"]);
    expect(body.guard).toBe("0x00000000000000000000000000000000000000aa");
    expect(body.maxNotionalPerDayUsdt).toBe("50000000"); // 50% of $100 (CELO under the kept 10 is not invested)
    const [row] = await db.select().from(s.sessionKeys);
    expect(row.status).toBe("pending");
    expect(row.walletAddress).toBe(W);
    const secret = unseal(row.secretEnc!, KEY, body.sessionAddress.toLowerCase()) as `0x${string}`;
    const acct = privateKeyToAccount(secret);
    expect(acct.address).toBe(body.sessionAddress);
    expect(acct.publicKey).toBe(body.sessionPublicKey);
    expect(row.caps).toEqual(body.caps);
    expect(row.expiresAt!.getTime()).toBe(body.expiry * 1000);
    expect(row.publicKey).toBe(body.sessionPublicKey);
  });

  it("503 when Altana's fee cannot be read; no session is created", async () => {
    vi.mocked(readRegistrationFee).mockRejectedValueOnce(new Error("stale feed"));
    const { res, body } = await newKey();
    expect(res.status).toBe(503);
    expect(body).toEqual({ error: "Altana fee unavailable, try again" });
    expect(await db.select().from(s.sessionKeys)).toEqual([]);
  });

  it("400 on a non-address wallet", async () => {
    expect((await create(post("/api/session-key", { wallet: "0x123" }))).status).toBe(400);
  });

  it("400 when the wallet holds less than the minimum portfolio", async () => {
    vi.mocked(readHoldings).mockResolvedValueOnce({ USDT: 10_000_000n, XAUT0: 0n, CELO: 10n ** 18n });
    expect((await newKey()).res.status).toBe(400);
    expect(await db.select().from(s.sessionKeys)).toHaveLength(0);
  });

  it("6th create for one wallet in an hour → 429 (even from new IPs)", async () => {
    for (let i = 0; i < 5; i++) expect((await newKey()).res.status).toBe(200);
    expect((await newKey()).res.status).toBe(429);
  });

  it("6th create from one IP in an hour → 429 (even for new wallets)", async () => {
    const wallet = (i: number) => `0x${String(i + 2).repeat(40)}` as `0x${string}`;
    for (let i = 0; i < 5; i++) expect((await create(post("/api/session-key", { wallet: wallet(i) }, "9.9.9.9"))).status).toBe(200);
    expect((await create(post("/api/session-key", { wallet: wallet(5) }, "9.9.9.9"))).status).toBe(429);
  });
});

describe("POST /api/session-key/activate", () => {
  it("rolls back portfolio creation when the final session write fails", async () => {
    const { body } = await newKey();
    await db.execute(sql.raw("alter table session_keys add constraint inject_failure check (status <> 'active')"));
    await expect(activate(post("/api/session-key/activate", { wallet: W, sessionAddress: body.sessionAddress, preset: "balanced" }))).rejects.toThrow();
    expect(await db.select().from(s.portfolios)).toHaveLength(0);
    expect((await db.select().from(s.sessionKeys))[0].status).toBe("pending");
  });

  it("consumes a pending grant once for concurrent activation requests", async () => {
    const { body } = await newKey();
    const request = () => activate(post("/api/session-key/activate", { wallet: W, sessionAddress: body.sessionAddress, preset: "balanced" }));
    const results = await Promise.all([request(), request()]);
    expect(results.filter(r => r.status === 200)).toHaveLength(1);
    expect(results.filter(r => r.headers.has("set-cookie"))).toHaveLength(1);
    expect(await db.select().from(s.portfolios)).toHaveLength(1);
  });
  it("409 when the KeyStore does not hold the key; nothing is created", async () => {
    const { body } = await newKey();
    vi.mocked(isSessionValid).mockResolvedValueOnce(false);
    const res = await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: body.sessionAddress, preset: "balanced" }));
    expect(res.status).toBe(409);
    expect(await db.select().from(s.portfolios)).toHaveLength(0);
    const [row] = await db.select().from(s.sessionKeys);
    expect(row.status).toBe("pending");
  });

  it("success: checks the keyId derived from the sealed secret, sets the auth cookie, creates one portfolio with the preset", async () => {
    const { body } = await newKey();
    const res = await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: body.sessionAddress, preset: "balanced" }));
    expect(res.status).toBe(200);
    expect(isSessionValid).toHaveBeenCalledWith(W, sessionKeyId(body.sessionPublicKey));
    const cookie = res.headers.get("set-cookie")!;
    expect(readAuthWallet(new Request("http://x", { headers: { cookie: cookie.split(";")[0] } }))).toBe(W);
    const { portfolioId } = await res.json();
    const ps = await db.select().from(s.portfolios);
    expect(ps).toHaveLength(1);
    expect([ps[0].id, ps[0].preset, ps[0].targets]).toEqual([portfolioId, "balanced", PRESETS.balanced]);
    const [row] = await db.select().from(s.sessionKeys);
    expect(row.status).toBe("active");
    expect(row.caps).toEqual(body.caps);
  });

  it("second activate with a preset while a live portfolio exists → 409; the running session is untouched", async () => {
    const a = (await newKey()).body;
    await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: a.sessionAddress, preset: "balanced" }));
    const b = (await newKey()).body;
    const res = await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: b.sessionAddress, preset: "growth" }));
    expect(res.status).toBe(409);
    expect(await db.select().from(s.portfolios)).toHaveLength(1);
    const [first] = await db.select().from(s.sessionKeys).where(eq(s.sessionKeys.address, a.sessionAddress.toLowerCase()));
    expect(first.status).toBe("active");
  });

  it("renewal: activate without a preset keeps the portfolio and swaps the active session", async () => {
    const a = (await newKey()).body;
    await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: a.sessionAddress, preset: "balanced" }));
    const b = (await newKey()).body;
    const res = await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: b.sessionAddress }));
    expect(res.status).toBe(200);
    expect(await db.select().from(s.portfolios)).toHaveLength(1);
    const rows = await db.select().from(s.sessionKeys);
    expect(Object.fromEntries(rows.map((r) => [r.address, [r.status, r.secretEnc === null]]))).toEqual({
      [a.sessionAddress.toLowerCase()]: ["revoked", true],
      [b.sessionAddress.toLowerCase()]: ["active", false],
    });
  });

  it("renewal of a running portfolio is allowed under $30 down to the running floor; a new setup is not", async () => {
    const a = (await newKey()).body;
    await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: a.sessionAddress, preset: "balanced" }));
    const [p] = await db.select().from(s.portfolios);
    await db.update(s.portfolios).set({ lastRebalanceAt: new Date() }).where(eq(s.portfolios.id, p.id));
    vi.mocked(readHoldings).mockResolvedValueOnce({ USDT: 25_000_000n, XAUT0: 0n, CELO: 10n ** 18n });
    expect((await newKey()).res.status).toBe(200);
    vi.mocked(readHoldings).mockResolvedValueOnce({ USDT: 19_000_000n, XAUT0: 0n, CELO: 10n ** 18n });
    expect((await newKey()).res.status).toBe(400);
  });

  it("renewal with the Orchestrator wildcard still visible → retryable 409, then activates once narrowed", async () => {
    const a = (await newKey()).body;
    await activate(post("/api/session-key/activate", { wallet: W, sessionAddress: a.sessionAddress, preset: "balanced" }));
    const b = (await newKey()).body;
    const { readGrant } = await import("@/lib/chain/setup");
    vi.mocked(readGrant).mockResolvedValueOnce("wildcard");
    const renew = () => activate(post("/api/session-key/activate", { wallet: W, sessionAddress: b.sessionAddress }));
    const first = await renew();
    expect([first.status, (await first.json()).error]).toEqual([409, "session not narrowed on-chain"]);
    expect((await renew()).status).toBe(200);
  });

  it("400 on an unknown preset or bad address; 404 for an unknown session; no-preset activate without a portfolio → 400", async () => {
    const { body } = await newKey();
    const act = (b: unknown) => activate(post("/api/session-key/activate", b)).then((r) => r.status);
    expect(await act({ wallet: W, sessionAddress: body.sessionAddress, preset: "yolo" })).toBe(400);
    expect(await act({ wallet: "nope", sessionAddress: body.sessionAddress, preset: "balanced" })).toBe(400);
    expect(await act({ wallet: W, sessionAddress: `0x${"3".repeat(40)}`, preset: "balanced" })).toBe(404);
    expect(await act({ wallet: W, sessionAddress: body.sessionAddress })).toBe(400);
  });
});

describe("resumable onboarding", () => {
  async function start() {
    const response = await create(post("/api/session-key", { wallet: W, preset: "balanced" }));
    const { sessionAddress } = await response.json();
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const req = (path: string, body?: unknown) => {
      const r = body ? post(path, body) : new Request("http://x" + path);
      r.headers.set("cookie", cookie);
      return r;
    };
    return { req, sessionAddress, path: "/api/session-key/recovery?wallet=" + W };
  }

  it("recovers the same pending key and prevents activation once removal begins", async () => {
    const { req, path, sessionAddress } = await start();
    const { GET, POST } = await import("@/app/api/session-key/recovery/route");
    const { readSetupState } = await import("@/lib/chain/setup");
    expect(await (await GET(req(path))).json()).toMatchObject({ status: "pending", snapshot: { sessionAddress: sessionAddress.toLowerCase() } });
    expect((await create(req("/api/session-key", { wallet: W, preset: "balanced" }))).status).toBe(409);
    expect(await db.select().from(s.sessionKeys)).toHaveLength(1);
    expect((await POST(req(path, { action: "close" }))).status).toBe(200);
    expect((await activate(req("/api/session-key/activate", { wallet: W, sessionAddress, preset: "balanced" }))).status).toBe(409);
    expect((await POST(req(path, { action: "finish" }))).status).toBe(409);
    expect((await db.select().from(s.sessionKeys))[0].status).toBe("pending");
    vi.mocked(readSetupState).mockResolvedValueOnce({ grant: "absent", approvedTokens: [], missingApprovals: [W], limitsMatch: true, expired: false, v1ApprovedTokens: [] });
    expect((await POST(req(path, { action: "finish" }))).status).toBe(200);
    expect((await db.select().from(s.sessionKeys))[0]).toMatchObject({ status: "revoked", secretEnc: null });
  });

  it("rejects a wider grant on the server, then recovers a lost successful activation response", async () => {
    const { req, path, sessionAddress } = await start();
    const { GET, POST } = await import("@/app/api/session-key/recovery/route");
    const { readSetupState } = await import("@/lib/chain/setup");
    const act = () => activate(req("/api/session-key/activate", { wallet: W, sessionAddress, preset: "balanced" }));
    vi.mocked(readSetupState).mockResolvedValueOnce({ grant: "mismatch", approvedTokens: [W], missingApprovals: [], limitsMatch: true, expired: false, v1ApprovedTokens: [] });
    expect((await act()).status).toBe(409);
    expect((await act()).status).toBe(200);
    expect(await (await GET(req(path))).json()).toEqual({ status: "active" });
    expect((await POST(req(path, { action: "dashboard" }))).headers.get("set-cookie")).toContain("sf_auth=");
    expect(await db.select().from(s.portfolios)).toHaveLength(1);
  });

  it("binds recovery to the browser that started setup, even after the grant is public", async () => {
    const created = await create(post("/api/session-key", { wallet: W, preset: "balanced" }));
    const session = await created.json();
    expect(created.headers.get("set-cookie")).toContain("HttpOnly");
    const response = await activate(post("/api/session-key/activate", { wallet: W, preset: "balanced", sessionAddress: session.sessionAddress }));
    expect(response.status).toBe(403);
    expect(await db.select().from(s.portfolios)).toHaveLength(0);
  });
});
