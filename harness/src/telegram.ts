import type { Env } from "./env";

const MAX_LENGTH = 4096; // Telegram's limit per message

export interface Update {
  update_id: number;
  message?: {
    text?: string;
    chat: { id: number; type: string };
    from?: { id: number };
  };
}

export async function sendMessage(env: Env, chatId: number, text: string) {
  const base = env.TELEGRAM_API_URL ?? "https://api.telegram.org";
  for (let start = 0; start < text.length; start += MAX_LENGTH) {
    const response = await fetch(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(start, start + MAX_LENGTH) }),
    });
    // Don't log the URL: it contains the bot token.
    if (!response.ok) console.error(`Telegram sendMessage failed: ${response.status}`);
  }
}
