import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOKEN_ICONS } from "@/app/_components/token-icon";
import { GUARD_TOKENS } from "@/lib/config";

describe("token icons", () => {
  it("every listed icon file exists", () => {
    for (const src of Object.values(TOKEN_ICONS)) expect(existsSync(`public${src}`), src).toBe(true);
  });
  it("only USDT still falls back to a colour disc (logo not supplied yet)", () => {
    expect(GUARD_TOKENS.filter((a) => !TOKEN_ICONS[a])).toEqual(["USDT"]);
  });
});
