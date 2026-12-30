import { createMCPClient } from "@ai-sdk/mcp";
import { hasToolCall, tool, type ToolSet } from "ai";

// Tools the model is allowed to use.
const ALLOWED = ["save_translation"];

// A new connection per turn, so a restarted MCP server never leaves us with a stale session.
export async function connectTools(url?: string, apiKey?: string) {
  const none = { tools: {} as ToolSet, close: async () => {} };
  if (!url || !apiKey) return none;
  try {
    const client = await createMCPClient({
      protocolVersionDiscovery: false, // our server expects `initialize` first
      transport: {
        type: "http",
        url,
        headers: { Authorization: `Bearer ${apiKey}` },
        redirect: "follow", // Workers doesn't support the library's default, "error"
      },
    });
    const all = await client.tools();
    const tools = Object.fromEntries(Object.entries(all).filter(([name]) => ALLOWED.includes(name)));
    return { tools: tools as ToolSet, close: () => client.close() };
  } catch (error) {
    console.error("Could not reach the MCP server:", error);
    return none;
  }
}

export type Translation = {
  source_language: string;
  target_language: string;
  source_text: string;
  translation: string;
  source_example: string;
  translated_example: string;
};

// What the model gets instead of the real tool: it can propose a save, never perform one.
export function proposalOnly(tools: ToolSet, onPropose: (args: Translation) => Promise<void>): ToolSet {
  const real = tools.save_translation;
  if (!real) return {};
  return {
    save_translation: tool({
      description: real.description as string,
      inputSchema: real.inputSchema,
      execute: async (args) => {
        await onPropose(args as Translation);
        return "Shown to the user with Save and Discard buttons. Not saved yet.";
      },
    }),
  };
}

export const stopAfterProposal = hasToolCall("save_translation");

// Called by our code once the user has tapped Save.
export async function save(args: Translation, url?: string, apiKey?: string): Promise<boolean> {
  const { tools, close } = await connectTools(url, apiKey);
  try {
    const execute = tools.save_translation?.execute;
    if (!execute) return false;
    const result = (await execute(args, { toolCallId: crypto.randomUUID(), messages: [] } as never)) as {
      isError?: boolean;
    };
    return !result.isError;
  } catch (error) {
    console.error("Save failed:", error);
    return false;
  } finally {
    await close();
  }
}
