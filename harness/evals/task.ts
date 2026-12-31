// One agent turn, as the evals run it. Tools are fakes: nothing is saved.
import { createMistral } from "@ai-sdk/mistral";
import { tool, type ToolSet, type UIMessage } from "ai";
import { z } from "zod";
import { streamAgent } from "../src/agent-core";
import { flashcardTool, stopAfterFlashcards } from "../src/flashcards";
import { proposalOnly, stopAfterProposal } from "../src/mcp";
import type { AgentOutput, Args, Previous } from "./types";

const userMessage = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });

// The earlier turn, in the shape the Durable Object stores it.
const earlierTurn = ({ input, args }: Previous): UIMessage[] => [
  userMessage("0", input),
  {
    id: "0-reply",
    role: "assistant",
    parts: [
      {
        type: "tool-save_translation",
        toolCallId: "call_0",
        state: "output-available",
        input: args,
        output: "Shown to the user with Save and Discard buttons. Not saved yet.",
      },
    ],
  },
];

// Same name, description and inputs as the tool on the MCP server. Keep them in step.
const field = (description: string) => z.string().describe(description);
const mcpTools: ToolSet = {
  save_translation: tool({
    description: "Save a translation to the user's vocabulary. Call this after translating something for the user.",
    inputSchema: z.object({
      source_language: field("Language of the original text, e.g. 'en'"),
      target_language: field("Language translated into, e.g. 'fr'"),
      source_text: field("The word or phrase the user asked to translate"),
      translation: field("Its translation"),
      source_example: field("Example sentence using it, in the origin language"),
      translated_example: field("The example sentence in the target language"),
    }),
    execute: async () => "Saved.",
  }),
};

// Mistral models go to Mistral's API, any other name to OpenAI.
const mistral = createMistral({ apiKey: process.env.MISTRAL_API_KEY?.trim() });
const languageModel = (model: string) => (/^(ministral|mistral)-/.test(model) ? mistral(model) : undefined);

export async function runAgent(input: string, model: string, previous?: Previous): Promise<AgentOutput> {
  const tools = { ...proposalOnly(mcpTools, async () => {}), start_flashcards: flashcardTool(() => {}) };
  const result = await streamAgent(
    { apiKey: process.env.OPENAI_API_KEY!, model, languageModel: languageModel(model) },
    [...(previous ? earlierTurn(previous) : []), userMessage("1", input)],
    tools,
    async () => {},
    [stopAfterProposal, stopAfterFlashcards],
  );
  const call = (await result.steps).flatMap((step) => step.toolCalls)[0];
  return {
    toolCall: call ? { name: call.toolName, args: call.input as Args } : null,
    text: await result.text,
  };
}
