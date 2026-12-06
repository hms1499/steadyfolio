const DAY_MS = 86_400_000;
const REMIND_DAYS = 3;
const MAX_AHEAD_MS = 366 * DAY_MS;

const day = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

/**
 * An all-day calendar reminder to renew agent access, three days before `expiresAt` (today if that has passed).
 * Null for an expiry that is invalid, past or more than a year away (the value comes from a query string).
 */
export function renewalIcs(expiresAt: Date, now: Date, dashboardUrl: string): string | null {
  const t = expiresAt.getTime();
  if (!Number.isFinite(t) || t <= now.getTime() || t > now.getTime() + MAX_AHEAD_MS) return null;
  const on = new Date(Math.max(now.getTime(), t - REMIND_DAYS * DAY_MS));
  const ends = expiresAt.toUTCString().slice(0, 16); // "Thu, 31 Dec 2026"
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Steadyfolio//Renewal reminder//EN", "BEGIN:VEVENT",
    `UID:renewal-${stamp(expiresAt)}@steadyfolio`, `DTSTAMP:${stamp(now)}`,
    `DTSTART;VALUE=DATE:${day(on)}`, `DTEND;VALUE=DATE:${day(new Date(on.getTime() + DAY_MS))}`,
    "SUMMARY:Renew Steadyfolio agent access",
    `DESCRIPTION:The agent stops trading when its access ends on ${ends}. Renew it under Access. Keep enough CELO for Altana's $0.50 registration fee. The dashboard shows the amount: ${dashboardUrl}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Renew Steadyfolio agent access", "TRIGGER:PT9H", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  // RFC 5545: escape commas in text, fold lines longer than 75 octets (all ASCII here).
  const fold = (l: string) => l.match(/.{1,74}/g)!.join("\r\n ");
  return lines.map((l) => fold(l.replaceAll(",", "\\,"))).join("\r\n") + "\r\n";
}
