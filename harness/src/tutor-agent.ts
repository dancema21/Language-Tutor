import { AIChatAgent } from "@cloudflare/ai-chat";
import { streamAgent } from "./agent-core";
import type { Env } from "./env";
import { callTool, connectTools, proposalOnly, stopAfterProposal, type Translation } from "./mcp";
import { card, escape } from "./card";
import {
  flashcardTool,
  renderCard,
  stopAfterFlashcards,
  summary,
  toFlashcard,
  type FlashcardRequest,
  type Result,
  type Session,
} from "./flashcards";
import { editCard, removeButtons, sendCard, sendMessage } from "./telegram";
import { MAX_VOICE_SECONDS, transcribeVoice, UNSUPPORTED_REPLY } from "./voice";

type Incoming = { chatId: number; text?: string; voice?: { file_id: string; duration: number } };
type Tap = { chatId: number; messageId: number; data: string };
type Pending = { id: string; args: Translation };

// One instance per Telegram chat. Message history is stored by AIChatAgent.
export class TutorAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 200; // limits storage; agent-core limits what the model sees

  private proposed = false;
  private flashcardRequest?: FlashcardRequest;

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
    const allTools = {
      ...proposal,
      start_flashcards: flashcardTool((args) => {
        this.flashcardRequest = args;
      }),
    };
    const result = await streamAgent(config, this.messages, allTools, close, [stopAfterProposal, stopAfterFlashcards]);
    return result.toUIMessageStreamResponse();
  }

  // Returns quickly so Telegram doesn't resend; the reply is produced from the queue.
  async receive(updateId: number, incoming: Incoming) {
    const key = `update:${updateId}`;
    if (await this.ctx.storage.get(key)) return; // already handled
    await this.ctx.storage.put(key, true);
    await this.queue("reply", incoming, { retry: { maxAttempts: 1 } });
  }

  async reply({ chatId, text: typed, voice }: Incoming) {
    // A voice message becomes text here; everything after is the same as typing it.
    let text = typed;
    if (voice) {
      if (voice.duration > MAX_VOICE_SECONDS) {
        return sendMessage(this.env, chatId, `Please keep voice messages under ${MAX_VOICE_SECONDS} seconds.`);
      }
      const heard = await transcribeVoice(this.env, voice.file_id);
      if (!heard) return sendMessage(this.env, chatId, "Sorry, I couldn't understand that. Please try again.");
      if ("unsupported" in heard) return sendMessage(this.env, chatId, UNSUPPORTED_REPLY);
      text = heard.text;
    }
    if (!text) return;

    this.proposed = false;
    this.flashcardRequest = undefined;
    const result = await this.saveMessages((messages) => [
      ...messages,
      { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] },
    ]);
    if (this.proposed) return this.showPreview(chatId);
    if (this.flashcardRequest) return this.startFlashcards(chatId, this.flashcardRequest);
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
    if (data.startsWith("fc:")) return this.answerFlashcard(chatId, messageId, data);
    const [action, id] = data.split(":");
    const pending = await this.ctx.storage.get<Pending>("pending");
    if (!pending || pending.id !== id) return removeButtons(this.env, chatId, messageId); // old button
    await this.ctx.storage.delete("pending"); // first, so a second tap can't save twice

    let outcome = "Discarded.";
    let status = "🗑 <i>Discarded</i>";
    if (action === "save") {
      await editCard(this.env, chatId, messageId, card(pending.args, "⏳ <i>Saving…</i>"));
      const saved = (await this.callMcp("save_translation", pending.args)) !== null;
      outcome = saved ? "Saved ✓" : "Could not save. Ask me for the translation again.";
      status = saved ? "✅ <b>Saved</b>" : "⚠️ <b>Could not save.</b> Ask me for the translation again.";
    }
    await editCard(this.env, chatId, messageId, card(pending.args, status));
    await this.note(outcome);
  }

  private async startFlashcards(chatId: number, { language, count, method }: FlashcardRequest) {
    // Send what was answered in an unfinished session first, so the search sees it.
    await this.endSession();
    const found = await this.callMcp("search_translations", { language, count, method });
    if (found === null) {
      return sendMessage(this.env, chatId, "Could not load your words. The server may be waking up: try again.");
    }
    const { translations } = JSON.parse(found);
    if (!translations.length) return sendMessage(this.env, chatId, `No saved words for "${language}" yet.`);

    const session: Session = {
      id: crypto.randomUUID().slice(0, 8),
      cards: translations.map((row: Parameters<typeof toFlashcard>[0]) => toFlashcard(row, language)),
      index: 0,
      results: [],
    };
    await this.ctx.storage.put("session", session);
    const { html, buttons } = renderCard(session, false);
    await sendCard(this.env, chatId, html, buttons);
  }

  private async answerFlashcard(chatId: number, messageId: number, data: string) {
    const [, id, index, action] = data.split(":");
    const session = await this.ctx.storage.get<Session>("session");
    // Buttons left over from an old session are removed.
    if (!session || session.id !== id) return removeButtons(this.env, chatId, messageId);
    // A second tap on an answered card is ignored: the message now shows the next card.
    if (session.index !== Number(index)) return;

    if (action === "knew" || action === "again") {
      const { translation_id } = session.cards[session.index]!;
      session.results.push({ translation_id, succeeded: action === "knew" });
      session.index++;
      await this.ctx.storage.put("session", session);
    }

    if (action !== "stop" && session.index < session.cards.length) {
      const { html, buttons } = renderCard(session, action === "reveal");
      return editCard(this.env, chatId, messageId, html, buttons);
    }

    const text = summary(session);
    await editCard(this.env, chatId, messageId, escape(text));
    const sent = await this.endSession();
    if (!sent) await sendMessage(this.env, chatId, "Your results are kept, and will be sent with the next session.");
    await this.note(`Flashcard session finished. ${text}`);
  }

  // Sends the results to the database once, at the end. Anything that fails is kept for next time.
  private async endSession(): Promise<boolean> {
    const session = await this.ctx.storage.get<Session>("session");
    const unsent = (await this.ctx.storage.get<Result[]>("unsent")) ?? [];
    const results = [...unsent, ...(session?.results ?? [])];
    await this.ctx.storage.put("unsent", results);
    await this.ctx.storage.delete("session");
    if (!results.length) return true;

    const sent = (await this.callMcp("update_translation_stats", { results: results.slice(0, 100) })) !== null;
    if (sent) await this.ctx.storage.put("unsent", results.slice(100));
    return sent;
  }

  private callMcp(name: string, args: unknown) {
    return callTool(name, args, this.env.MCP_URL, this.env.MCP_API_KEY);
  }

  // Tells the model what happened outside its turn.
  private async note(text: string) {
    await this.persistMessages([
      ...this.messages,
      { id: crypto.randomUUID(), role: "assistant", parts: [{ type: "text", text }] },
    ]);
  }
}
