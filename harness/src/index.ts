import { getAgentByName } from "agents";
import type { Env } from "./env";
import { answerCallback, type Update } from "./telegram";

export { TutorAgent } from "./tutor-agent";

// The only public route is the Telegram webhook; the agent is not exposed directly.
export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/telegram") {
      return new Response("Not found", { status: 404 });
    }
    const secret = request.headers.get("x-telegram-bot-api-secret-token");
    if (!env.TELEGRAM_WEBHOOK_SECRET || secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    const { update_id, message, callback_query: tap } = await request.json<Update>();
    const chat = message?.chat ?? tap?.message?.chat;
    const sender = message?.from ?? tap?.from;
    if (!chat || !sender || chat.type !== "private") return new Response("ok");

    const allowed = env.ALLOWED_TELEGRAM_IDS.split(",").map((id) => id.trim());
    if (!allowed.includes(String(sender.id))) {
      console.log(`Ignored message from user ${sender.id}`);
      return new Response("ok");
    }

    const agent = await getAgentByName(env.TUTOR, String(chat.id));
    if (tap?.data && tap.message) {
      ctx.waitUntil(answerCallback(env, tap.id));
      await agent.receiveTap(update_id, { chatId: chat.id, messageId: tap.message.message_id, data: tap.data });
    } else if (message?.text) {
      await agent.receive(update_id, { chatId: chat.id, text: message.text });
    } else if (message?.voice) {
      await agent.receive(update_id, { chatId: chat.id, voice: message.voice });
    }
    return new Response("ok");
  },
} satisfies ExportedHandler<Env>;
