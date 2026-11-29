import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { loadGuardSession, prepareGuardSession } from "../../scripts/verify/guard-session";

it("resumes the same sealed test session, and drops the key after expiry", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-session-"));
  try {
    const file = join(dir, "session");
    const key = randomBytes(32).toString("base64");
    const first = prepareGuardSession(file, key);
    expect(readFileSync(file, "utf8")).not.toContain(first.secret);
    expect(prepareGuardSession(file, key)).toEqual(first);
    expect(() => loadGuardSession(file, randomBytes(32).toString("base64"))).toThrow();
    expect(() => loadGuardSession(file, key, first.expiry)).toThrow(/expired/);
    expect(existsSync(file)).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
