import { AIChatAgent } from "@cloudflare/ai-chat";
import { streamAgent } from "./agent-core";
import type { Env } from "./env";
import { connectTools } from "./mcp";
import { sendMessage } from "./telegram";

type Incoming = { chatId: number; text: string };

// One instance per Telegram chat. Message history is stored by AIChatAgent.
export class TutorAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 200; // limits storage; agent-core limits what the model sees

  async onChatMessage() {
    const config = {
      apiKey: this.env.OPENAI_API_KEY,
      model: this.env.OPENAI_MODEL,
      baseURL: this.env.OPENAI_BASE_URL,
    };
    const { tools, close } = await connectTools(this.env.MCP_URL, this.env.MCP_API_KEY);
    const result = await streamAgent(config, this.messages, tools, close);
    return result.toUIMessageStreamResponse();
  }

  // Returns quickly so Telegram doesn't resend; the reply is produced from the queue.
  async receive(updateId: number, incoming: Incoming) {
    const key = `update:${updateId}`;
    if (await this.ctx.storage.get(key)) return; // already handled
    await this.ctx.storage.put(key, true);
    await this.queue("reply", incoming, { retry: { maxAttempts: 1 } });
  }

  async reply({ chatId, text }: Incoming) {
    const result = await this.saveMessages((messages) => [
      ...messages,
      { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] },
    ]);
    const last = this.messages.at(-1);
    const answer =
      result.status === "completed" && last?.role === "assistant"
        ? last.parts.map((part) => (part.type === "text" ? part.text : "")).join("")
        : "";
    if (!answer) console.error(`No reply from the model: ${result.status} ${result.error ?? ""}`);
    await sendMessage(this.env, chatId, answer || "Sorry, something went wrong. Please try again.");
  }
}
