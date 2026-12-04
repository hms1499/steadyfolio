import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOKEN_ICONS } from "@/app/_components/token-icon";
import { GUARD_TOKENS } from "@/lib/config";

describe("token icons", () => {
  it("every asset has an icon file", () => {
    for (const a of GUARD_TOKENS) expect(existsSync(`public${TOKEN_ICONS[a]}`), a).toBe(true);
  });
});
