// Voice messages: download from Telegram, transcribe, and hand the text to the normal flow.
import type { Env } from "./env";

const TRANSCRIPTION_MODEL = "gpt-transcribe";
export const MAX_VOICE_SECONDS = 60;
// Languages accepted by voice: Greek, Italian, French, Spanish, English, Portuguese.
const LANGUAGES = ["el", "it", "fr", "es", "en", "pt"];
export const UNSUPPORTED_REPLY =
  "I only master Greek, Italian, French, Spanish, English and Portuguese. Could you repeat in one of these?";
// Context only, with no example phrases that could bias what is heard.
const HINT = "A short request to a language tutor, often to translate a word or phrase. It can mix languages, mostly French, English and Italian.";

// Null means the transcription failed; unsupported means none of the accepted languages was heard.
export type Heard = { text: string } | { unsupported: true } | null;

export async function transcribeVoice(env: Env, fileId: string): Promise<Heard> {
  const telegram = env.TELEGRAM_API_URL ?? "https://api.telegram.org";
  try {
    const info = await fetch(`${telegram}/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`);
    const { result } = await info.json<{ result?: { file_path?: string } }>();
    if (!result?.file_path) throw new Error(`Telegram getFile failed: ${info.status}`);
    const audio = await fetch(`${telegram}/file/bot${env.TELEGRAM_BOT_TOKEN}/${result.file_path}`);
    if (!audio.ok) throw new Error(`Telegram download failed: ${audio.status}`);

    // No language is set: a request often mixes two.
    const form = new FormData();
    form.append("model", TRANSCRIPTION_MODEL);
    form.append("prompt", HINT);
    // Only a hint: other languages are still recognised, so the answer is checked below.
    for (const language of LANGUAGES) form.append("languages[]", language);
    form.append("file", new Blob([await audio.arrayBuffer()], { type: "audio/ogg" }), "voice.ogg");
    const response = await fetch(`${env.OPENAI_BASE_URL ?? "https://api.openai.com/v1"}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: form,
    });
    if (!response.ok) throw new Error(`Transcription failed: ${response.status} ${await response.text()}`);
    const { text, languages = [] } = await response.json<{ text: string; languages?: { code: string }[] }>();
    // An empty list means no language could be detected reliably.
    if (!languages.some(({ code }) => LANGUAGES.includes(code))) return { unsupported: true };
    return text.trim() ? { text: text.trim() } : null;
  } catch (error) {
    // Errors above never include the URL, which contains the bot token.
    console.error("Voice message failed:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}
