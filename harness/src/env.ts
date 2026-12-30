import type { TutorAgent } from "./tutor-agent";

export interface Env {
  TUTOR: DurableObjectNamespace<TutorAgent>;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ALLOWED_TELEGRAM_IDS: string; // comma-separated numeric user IDs
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;
  MCP_URL?: string;
  MCP_API_KEY?: string;
  // Only set to point at local stand-ins during tests.
  OPENAI_BASE_URL?: string;
  TELEGRAM_API_URL?: string;
}
