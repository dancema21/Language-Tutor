import type { Env } from "./env";

const MAX_LENGTH = 4096; // Telegram's limit per message

export interface Update {
  update_id: number;
  message?: {
    text?: string;
    voice?: { file_id: string; duration: number };
    chat: { id: number; type: string };
    from?: { id: number };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number };
    message?: { message_id: number; chat: { id: number; type: string } };
  };
}

export type Button = { text: string; callback_data: string };

async function call(env: Env, method: string, body: unknown) {
  const base = env.TELEGRAM_API_URL ?? "https://api.telegram.org";
  const response = await fetch(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  // Don't log the URL: it contains the bot token.
  if (!response.ok) console.error(`Telegram ${method} failed: ${response.status}`);
}

// Stops the spinner on the tapped button.
export const answerCallback = (env: Env, id: string) => call(env, "answerCallbackQuery", { callback_query_id: id });

export const removeButtons = (env: Env, chatId: number, messageId: number) =>
  call(env, "editMessageReplyMarkup", { chat_id: chatId, message_id: messageId });

// Editing a message without reply_markup also removes its buttons.
export const editCard = (env: Env, chatId: number, messageId: number, html: string, buttons?: Button[]) =>
  call(env, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: html,
    parse_mode: "HTML",
    ...(buttons && { reply_markup: { inline_keyboard: [buttons] } }),
  });

export const sendCard = (env: Env, chatId: number, html: string, buttons: Button[]) =>
  call(env, "sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [buttons] },
  });

export async function sendMessage(env: Env, chatId: number, text: string) {
  for (let start = 0; start < text.length; start += MAX_LENGTH) {
    await call(env, "sendMessage", { chat_id: chatId, text: text.slice(start, start + MAX_LENGTH) });
  }
}
