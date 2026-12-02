import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/agent-registration.json/route";

describe("GET /agent-registration.json", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("serves registration-v1 with the app origin and no registrations before AGENT_ID", async () => {
    vi.stubEnv("AGENT_ID", "");
    const j = await GET(new Request("https://app.example/agent-registration.json")).json();
    expect(j.type).toBe("https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
    expect(j.services).toEqual([{ name: "web", endpoint: "https://app.example" }]);
    expect(j.registrations).toEqual([]);
    expect(j.description).toMatch(/world gold price/);
    expect(j.description).toContain("WBTC and WETH");
    expect(j.description).toContain("No returns are promised");
  });
  it("lists the Celo registry entry once AGENT_ID is set", async () => {
    vi.stubEnv("AGENT_ID", "123");
    const j = await GET(new Request("https://app.example/agent-registration.json")).json();
    expect(j.registrations).toEqual([{ agentId: 123, agentRegistry: "eip155:42220:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" }]);
  });
});
