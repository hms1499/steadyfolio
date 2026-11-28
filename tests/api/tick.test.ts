import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/tick/route";

const req = (auth?: string) => new Request("http://x/api/tick", { method: "POST", headers: auth ? { authorization: auth } : {} });

describe("POST /api/tick auth", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("500 when TICK_SECRET is unset", async () => {
    vi.stubEnv("TICK_SECRET", "");
    vi.stubEnv("SESSION_ENC_KEY", "k");
    expect((await POST(req("Bearer "))).status).toBe(500);
  });
  it.each([undefined, "Bearer wrong", "Bearer s3cre", "s3cret"])("401 for %s", async (auth) => {
    vi.stubEnv("TICK_SECRET", "s3cret");
    vi.stubEnv("SESSION_ENC_KEY", "k");
    expect((await POST(req(auth))).status).toBe(401);
  });
  it("auth comes first: missing SESSION_ENC_KEY is 401 without the bearer, 500 with it", async () => {
    vi.stubEnv("TICK_SECRET", "s3cret");
    vi.stubEnv("SESSION_ENC_KEY", "");
    expect((await POST(req("Bearer nope"))).status).toBe(401);
    expect((await POST(req("Bearer s3cret"))).status).toBe(500);
  });
});
