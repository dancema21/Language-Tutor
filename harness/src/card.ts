// The confirmation card, in Telegram's HTML format.
import type { Translation } from "./mcp";

const FLAGS: Record<string, string> = { en: "🇬🇧", fr: "🇫🇷", it: "🇮🇹", es: "🇪🇸", de: "🇩🇪", pt: "🇵🇹" };

// Values come from the model, so they must not be read as HTML.
export const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export const flag = (code: string) => FLAGS[code.toLowerCase()] ?? `[${escape(code)}]`;

export function card(t: Translation, status: string) {
  return [
    `${flag(t.source_language)}  ${escape(t.source_text)}`,
    `${flag(t.target_language)}  <b>${escape(t.translation)}</b>`,
    "",
    `<blockquote><i>${escape(t.translated_example)}</i>\n${escape(t.source_example)}</blockquote>`,
    status,
  ].join("\n");
}
