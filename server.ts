import { FastMCP } from "fastmcp";
import { z } from "zod";

const server = new FastMCP({ name: "translation-mcp", version: "0.1.0" });

server.addTool({
  name: "ping",
  description: "Echo a message back with the server's current UTC time.",
  parameters: z.object({ message: z.string() }),
  execute: async ({ message }) => {
    const utcNow = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    return `${message} — server UTC: ${utcNow}`;
  },
});

const port = parseInt(process.env.PORT ?? "8000");

server.start({
  transportType: "httpStream",
  httpStream: {
    host: "0.0.0.0",
    port,
    endpoint: "/mcp",
  },
});
