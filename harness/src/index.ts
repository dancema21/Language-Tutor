import { getAgentByName } from "agents";
import type { Env } from "./env";
import type { Update } from "./telegram";

export { TutorAgent } from "./tutor-agent";

// The only public route is the Telegram webhook; the agent is not exposed directly.
export default {
  async fetch(request, env) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/telegram") {
      return new Response("Not found", { status: 404 });
    }
    const secret = request.headers.get("x-telegram-bot-api-secret-token");
    if (!env.TELEGRAM_WEBHOOK_SECRET || secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    const { update_id, message } = await request.json<Update>();
    if (!message?.text || !message.from || message.chat.type !== "private") return new Response("ok");

    const allowed = env.ALLOWED_TELEGRAM_IDS.split(",").map((id) => id.trim());
    if (!allowed.includes(String(message.from.id))) {
      console.log(`Ignored message from user ${message.from.id}`);
      return new Response("ok");
    }

    const agent = await getAgentByName(env.TUTOR, String(message.chat.id));
    await agent.receive(update_id, { chatId: message.chat.id, text: message.text });
    return new Response("ok");
  },
} satisfies ExportedHandler<Env>;
