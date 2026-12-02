import { renewalIcs } from "@/lib/notify/calendar";

/** `?until=<ISO expiry>` → an .ics reminder to renew agent access. Public: it carries no wallet data. */
export function GET(req: Request) {
  const url = new URL(req.url);
  const ics = renewalIcs(new Date(url.searchParams.get("until") ?? ""), new Date(), new URL("/dashboard", url).href);
  if (!ics) return Response.json({ error: "invalid until" }, { status: 400 });
  return new Response(ics, {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="steadyfolio-renewal.ics"' },
  });
}
