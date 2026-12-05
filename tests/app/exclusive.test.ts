import { describe, expect, it } from "vitest";
import { exclusive } from "@/app/dashboard/exclusive";

describe("exclusive", () => {
  it("ignores a second owner action while one runs, from any card", async () => {
    let release!: () => void;
    const calls: string[] = [];
    const first = exclusive(() => new Promise<void>((r) => { calls.push("first"); release = r; }));
    expect(await exclusive(async () => { calls.push("second"); })).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(await exclusive(async () => { calls.push("third"); })).toBe(true);
    expect(calls).toEqual(["first", "third"]);
  });
  it("releases the lock when the action fails", async () => {
    await expect(exclusive(async () => { throw new Error("cancelled"); })).rejects.toThrow("cancelled");
    expect(await exclusive(async () => {})).toBe(true);
  });
});
