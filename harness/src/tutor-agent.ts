import { AIChatAgent } from "@cloudflare/ai-chat";
import { streamAgent } from "./agent-core";
import type { Env } from "./env";
import { connectTools, proposalOnly, save, stopAfterProposal, type Translation } from "./mcp";
import { card } from "./card";
import { editCard, removeButtons, sendCard, sendMessage } from "./telegram";

type Incoming = { chatId: number; text: string };
type Tap = { chatId: number; messageId: number; data: string };
type Pending = { id: string; args: Translation };

// One instance per Telegram chat. Message history is stored by AIChatAgent.
export class TutorAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 200; // limits storage; agent-core limits what the model sees

  private proposed = false;

  async onChatMessage() {
    const config = {
      apiKey: this.env.OPENAI_API_KEY,
      model: this.env.OPENAI_MODEL,
      baseURL: this.env.OPENAI_BASE_URL,
    };
    const { tools, close } = await connectTools(this.env.MCP_URL, this.env.MCP_API_KEY);
    const proposal = proposalOnly(tools, async (args) => {
      await this.ctx.storage.put<Pending>("pending", { id: crypto.randomUUID(), args });
      this.proposed = true;
    });
    const result = await streamAgent(config, this.messages, proposal, close, stopAfterProposal);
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
    this.proposed = false;
    const result = await this.saveMessages((messages) => [
      ...messages,
      { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] },
    ]);
    if (this.proposed) return this.showPreview(chatId);
    const last = this.messages.at(-1);
    const answer =
      result.status === "completed" && last?.role === "assistant"
        ? last.parts.map((part) => (part.type === "text" ? part.text : "")).join("")
        : "";
    if (!answer) console.error(`No reply from the model: ${result.status} ${result.error ?? ""}`);
    await sendMessage(this.env, chatId, answer || "Sorry, something went wrong. Please try again.");
  }

  // Built from the tool arguments, so what you see is exactly what gets saved.
  private async showPreview(chatId: number) {
    const pending = await this.ctx.storage.get<Pending>("pending");
    if (!pending) return;
    const { id, args } = pending;
    await sendCard(this.env, chatId, card(args, "💾 <b>Save to your vocabulary?</b>"), [
      { text: "✅ Save", callback_data: `save:${id}` },
      { text: "✖️ Discard", callback_data: `discard:${id}` },
    ]);
  }

  async receiveTap(updateId: number, tap: Tap) {
    const key = `update:${updateId}`;
    if (await this.ctx.storage.get(key)) return;
    await this.ctx.storage.put(key, true);
    await this.queue("decide", tap, { retry: { maxAttempts: 1 } });
  }

  async decide({ chatId, messageId, data }: Tap) {
    const [action, id] = data.split(":");
    const pending = await this.ctx.storage.get<Pending>("pending");
    if (!pending || pending.id !== id) return removeButtons(this.env, chatId, messageId); // old button
    await this.ctx.storage.delete("pending"); // first, so a second tap can't save twice

    let outcome = "Discarded.";
    let status = "🗑 <i>Discarded</i>";
    if (action === "save") {
      await editCard(this.env, chatId, messageId, card(pending.args, "⏳ <i>Saving…</i>"));
      const saved = await save(pending.args, this.env.MCP_URL, this.env.MCP_API_KEY);
      outcome = saved ? "Saved ✓" : "Could not save. Ask me for the translation again.";
      status = saved ? "✅ <b>Saved</b>" : "⚠️ <b>Could not save.</b> Ask me for the translation again.";
    }
    await editCard(this.env, chatId, messageId, card(pending.args, status));
    // Tell the model what happened, for the next turn.
    await this.persistMessages([
      ...this.messages,
      { id: crypto.randomUUID(), role: "assistant", parts: [{ type: "text", text: outcome }] },
    ]);
  }
}
