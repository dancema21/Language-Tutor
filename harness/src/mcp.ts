import { createMCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";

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
