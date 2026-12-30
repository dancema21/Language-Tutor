import { createMCPClient } from "@ai-sdk/mcp";
import { hasToolCall, tool, type ToolSet } from "ai";

// MCP tools the model is allowed to see. The others are only called by our code.
const MODEL_TOOLS = ["save_translation"];

// A new connection each time, so a restarted MCP server never leaves us with a stale session.
export async function connectTools(url?: string, apiKey?: string, allowed = MODEL_TOOLS) {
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
    const tools = Object.fromEntries(Object.entries(all).filter(([name]) => allowed.includes(name)));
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

// Calls an MCP tool from our own code. Returns the result text, or null if it failed.
export async function callTool(name: string, args: unknown, url?: string, apiKey?: string): Promise<string | null> {
  const { tools, close } = await connectTools(url, apiKey, [name]);
  try {
    const execute = tools[name]?.execute;
    if (!execute) return null;
    const result = (await execute(args as never, { toolCallId: crypto.randomUUID(), messages: [] } as never)) as {
      isError?: boolean;
      content?: { type: string; text?: string }[];
    };
    const text = result.content?.[0]?.text ?? "";
    if (result.isError) console.error(`${name} failed: ${text}`);
    return result.isError ? null : text;
  } catch (error) {
    console.error(`${name} failed:`, error);
    return null;
  } finally {
    await close();
  }
}
