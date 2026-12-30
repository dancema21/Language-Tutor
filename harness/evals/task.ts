// One agent turn, as the evals run it. Tools are fakes: nothing is saved.
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { streamAgent } from "../src/agent-core";
import { flashcardTool, stopAfterFlashcards } from "../src/flashcards";
import { proposalOnly, stopAfterProposal } from "../src/mcp";
import type { AgentOutput, Args } from "./types";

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

export async function runAgent(input: string, model: string): Promise<AgentOutput> {
  const tools = { ...proposalOnly(mcpTools, async () => {}), start_flashcards: flashcardTool(() => {}) };
  const result = await streamAgent(
    { apiKey: process.env.OPENAI_API_KEY!, model },
    [{ id: "1", role: "user", parts: [{ type: "text", text: input }] }],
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
