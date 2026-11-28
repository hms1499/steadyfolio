/** Team alert via Telegram. No-op when not configured; never throws. */
export async function teamAlert(text: string): Promise<void> {
  const token = process.env.TEAM_TELEGRAM_BOT_TOKEN;
  const chat = process.env.TEAM_TELEGRAM_CHAT_ID;
  if (!token || !chat) return void console.error(`[team-alert] ${text}`);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000) }),
    });
    if (!r.ok) console.error(`[team-alert] telegram ${r.status}: ${text}`);
  } catch (e) {
    console.error(`[team-alert] telegram failed (${(e as Error).message}): ${text}`);
  }
}
