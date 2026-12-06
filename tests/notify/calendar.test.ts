import { describe, expect, it } from "vitest";
import { renewalIcs } from "@/lib/notify/calendar";

const NOW = new Date("2026-12-02T10:00:00Z");
const URL = "https://steadyfolio.vercel.app/dashboard";

describe("renewalIcs", () => {
  it("is an all-day reminder three days before access ends, with CRLF lines", () => {
    const ics = renewalIcs(new Date("2026-12-31T13:53:31Z"), NOW, URL)!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261229\r\n");
    expect(ics).toContain("UID:renewal-20261231T135331Z@steadyfolio\r\n");
    expect(ics).toContain("DTSTAMP:20261202T100000Z\r\n");
    expect(ics).toContain("SUMMARY:Renew Steadyfolio agent access\r\n");
    expect(ics.replaceAll("\r\n ", "")).toContain(URL); // unfolded
    expect(ics.replaceAll("\r\n ", "")).toContain("Keep enough CELO for Altana's $0.50 registration fee. The dashboard shows the amount");
    expect(ics).not.toContain("9.5");
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
    expect(ics).not.toMatch(/[^\\],/); // commas in text must be escaped
  });
  it("moves a reminder that would be in the past to today", () => {
    expect(renewalIcs(new Date("2026-12-03T00:00:00Z"), NOW, URL)).toContain("DTSTART;VALUE=DATE:20261202\r\n");
  });
  it("refuses an expiry that is past or more than a year away", () => {
    expect(renewalIcs(new Date("2026-12-01T00:00:00Z"), NOW, URL)).toBeNull();
    expect(renewalIcs(new Date("2028-01-01T00:00:00Z"), NOW, URL)).toBeNull();
    expect(renewalIcs(new Date("nope"), NOW, URL)).toBeNull();
  });
});
