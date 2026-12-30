// The model call. No Cloudflare or Telegram imports, so evals can run it directly.
import { createOpenAI } from "@ai-sdk/openai";
import { convertToModelMessages, isStepCount, streamText, type StopCondition, type ToolSet, type UIMessage } from "ai";
import { SYSTEM_PROMPT } from "./system-prompt";

const HISTORY_LIMIT = 20;

export interface ModelConfig {
  apiKey: string;
  model: string;
  baseURL?: string;
}

export async function streamAgent(
  config: ModelConfig,
  messages: UIMessage[],
  tools: ToolSet,
  onDone: () => Promise<void>,
  stopOn?: StopCondition<ToolSet>,
) {
  const openai = createOpenAI({ apiKey: config.apiKey, baseURL: config.baseURL });
  return streamText({
    model: openai(config.model),
    instructions: SYSTEM_PROMPT,
    // Trim whole messages, so a tool call is never separated from its result.
    messages: await convertToModelMessages(messages.slice(-HISTORY_LIMIT)),
    tools,
    stopWhen: stopOn ? [isStepCount(5), stopOn] : isStepCount(5),
    onFinish: onDone,
    onError: async ({ error }) => {
      console.error("Model call failed:", error);
      await onDone();
    },
  });
}
