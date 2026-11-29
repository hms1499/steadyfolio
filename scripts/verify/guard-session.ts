import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { generatePrivateKey } from "viem/accounts";
import type { Hex } from "viem";
import { RULES } from "../../lib/config";
import { seal, unseal } from "../../lib/crypto/sealed";

type GuardSession = { secret: Hex; expiry: number };

export function loadGuardSession(file: string, key: string, now = Math.floor(Date.now() / 1000)): GuardSession {
  const record = JSON.parse(unseal(readFileSync(file, "utf8"), key, "steadyfolio:guard-spike")) as GuardSession;
  if (now >= record.expiry) {
    unlinkSync(file);
    throw new Error("guard session expired; its sealed key was removed");
  }
  return record;
}

export function prepareGuardSession(file: string, key: string): GuardSession {
  if (existsSync(file)) return loadGuardSession(file, key);
  const record = { secret: generatePrivateKey(), expiry: Math.floor(Date.now() / 1000) + RULES.sessionDays * 86400 };
  const sealed = seal(JSON.stringify(record), key, "steadyfolio:guard-spike");
  writeFileSync(file, sealed, { mode: 0o600, flag: "wx" });
  return record;
}
