const REGISTRY = "eip155:42220:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";

/** ERC-8004 registration file (registration-v1). AGENT_ID is set after scripts/register-agent.ts has run. */
export function GET(req: Request) {
  const appUrl = new URL(req.url).origin;
  const agentId = process.env.AGENT_ID;
  return Response.json({
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "Steadyfolio",
    description:
      "Keeps a preset USDT / gold (XAUt0) / BTC / ETH portfolio on target inside each user's own Altana passkey wallet on Celo, " +
      "trading only through a non-custodial guard contract. XAUt0 tracks the world gold price, not physical or local gold. " +
      "BTC and ETH here are WBTC and WETH, bridged to Celo by the Celo native bridge. They track the BTC and ETH prices. Withdrawals from Steadyfolio pay out in USDT. No returns are promised.",
    image: `${appUrl}/steadyfolio-mark.png`, // 1024 px transparent brand mark
    services: [{ name: "web", endpoint: appUrl }],
    x402Support: false,
    active: true,
    supportedTrust: ["reputation"],
    registrations: agentId ? [{ agentId: Number(agentId), agentRegistry: REGISTRY }] : [],
  });
}
