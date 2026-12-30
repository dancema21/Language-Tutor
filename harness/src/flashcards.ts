// Flashcard session logic and card text. No model calls happen during a session.
import { hasToolCall, tool } from "ai";
import { z } from "zod";
import { escape, flag } from "./card";
import type { Button } from "./telegram";

const request = z.object({
  language: z.string().regex(/^[a-zA-Z]{2}$/).describe("2-letter code of the language to practise, e.g. 'it'"),
  count: z.number().int().min(1).max(20).default(5),
  method: z.enum(["most_recent", "most_relevant"]).default("most_recent"),
});
export type FlashcardRequest = z.infer<typeof request>;

export const flashcardTool = (onStart: (args: FlashcardRequest) => void) =>
  tool({
    description: "Start a flashcard session on the user's saved words. The app shows the cards itself.",
    inputSchema: request,
    execute: async (args) => {
      onStart(args);
      return "The app is now showing the flashcards.";
    },
  });

export const stopAfterFlashcards = hasToolCall("start_flashcards");

type Side = { language: string; text: string; example: string };
export type Flashcard = { translation_id: string; front: Side; back: Side };
export type Result = { translation_id: string; succeeded: boolean };
export type Session = { id: string; cards: Flashcard[]; index: number; results: Result[] };

type Row = {
  id: string;
  source_language: string;
  target_language: string;
  source_text: string;
  translation: string;
  source_example: string;
  translated_example: string;
};

// The practised language is always on the back, whichever way the word was saved.
export function toFlashcard(row: Row, language: string): Flashcard {
  const source = { language: row.source_language, text: row.source_text, example: row.source_example };
  const target = { language: row.target_language, text: row.translation, example: row.translated_example };
  const savedAsSource = row.source_language.toLowerCase() === language.toLowerCase();
  return { translation_id: row.id, front: savedAsSource ? target : source, back: savedAsSource ? source : target };
}

export function renderCard(session: Session, revealed: boolean): { html: string; buttons: Button[] } {
  const { front, back } = session.cards[session.index]!;
  const data = (action: string) => `fc:${session.id}:${session.index}:${action}`;
  // Front: the word and its example sentence, both to be translated. Back: their translations.
  const side = ({ language, text, example }: Side) =>
    `${flag(language)}  <b>${escape(text)}</b>\n<blockquote><i>${escape(example)}</i></blockquote>`;
  const lines = [`<i>Card ${session.index + 1} of ${session.cards.length}</i>`, "", side(front)];
  if (revealed) lines.push("", side(back));
  const stop = { text: "⏹ Stop", callback_data: data("stop") };
  const buttons = revealed
    ? [
        { text: "❌ Again", callback_data: data("again") },
        { text: "✅ Knew it", callback_data: data("knew") },
        stop,
      ]
    : [{ text: "👀 Reveal", callback_data: data("reveal") }, stop];
  return { html: lines.join("\n"), buttons };
}

export function summary(session: Session) {
  const { cards, results } = session;
  if (!results.length) return "Session stopped. No cards answered.";
  const missed = cards
    .filter((c) => results.some((r) => r.translation_id === c.translation_id && !r.succeeded))
    .map((c) => c.back.text);
  const score = `You knew ${results.length - missed.length} of ${results.length}.`;
  return missed.length ? `${score}\nTo retrain: ${missed.join(", ")}` : score;
}
