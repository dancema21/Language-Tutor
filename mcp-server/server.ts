import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { randomUUID } from "node:crypto";
import { db } from "./db.ts";
import { z } from "zod";
import type { Request, Response } from "express";

// --- MCP server factory ---

function buildMcpServer() {
  const server = new McpServer({ name: "translation-mcp", version: "0.1.0" });

  server.registerTool(
    "ping",
    {
      description: "Echo a message back with the server's current UTC time.",
      inputSchema: { message: z.string() },
    },
    async ({ message }) => ({
      content: [
        {
          type: "text",
          text: `${message} — server UTC: ${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}`,
        },
      ],
    }),
  );

  server.registerTool(
    "save_translation",
    {
      description:
        "Save a translation to the user's vocabulary. Call this after translating something for the user.",
      inputSchema: {
        source_language: z.string().describe("Language of the original text, e.g. 'en'"),
        target_language: z.string().describe("Language translated into, e.g. 'fr'"),
        source_text: z.string().describe("The word or phrase the user asked to translate"),
        translation: z.string().describe("Its translation"),
        source_example: z.string().describe("Example sentence using it, in the origin language"),
        translated_example: z.string().describe("The example sentence in the target language"),
      },
    },
    async (input) => {
      const { error } = await db.from("translations").insert(input);
      if (error) {
        return { content: [{ type: "text", text: `Could not save: ${error.message}` }], isError: true };
      }
      return { content: [{ type: "text", text: "Translation saved." }] };
    },
  );

  server.registerTool(
    "search_translations",
    {
      description: "Retrieve saved translations that involve a language, on either side.",
      inputSchema: {
        language: z.string().regex(/^[a-zA-Z]{2}$/).describe("2-letter code, e.g. 'it'"),
        count: z.number().int().min(1).max(20).default(5),
        method: z.enum(["most_recent", "most_relevant"]).default("most_recent"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ language, count, method }) => {
      let query = db
        .from("translations")
        .select("id, source_language, target_language, source_text, translation, source_example, translated_example")
        .or(`source_language.ilike.${language},target_language.ilike.${language}`);
      query =
        method === "most_recent"
          ? query.order("timestamp", { ascending: false })
          : // Never tested first, then lowest success rate, then longest since tested.
            query
              .order("success_rate", { ascending: true, nullsFirst: true })
              .order("last_tested", { ascending: true, nullsFirst: true });

      const { data, error } = await query.limit(count);
      if (error) {
        return { content: [{ type: "text", text: `Could not search: ${error.message}` }], isError: true };
      }
      return { content: [{ type: "text", text: JSON.stringify({ translations: data }) }] };
    },
  );

  server.registerTool(
    "update_translation_stats",
    {
      description: "Record quiz results for saved translations.",
      inputSchema: {
        results: z
          .array(z.object({ translation_id: z.string().uuid(), succeeded: z.boolean() }))
          .min(1)
          .max(100),
      },
    },
    async ({ results }) => {
      for (const { translation_id, succeeded } of results) {
        const { data: row, error: readError } = await db
          .from("translations")
          .select("number_tests, number_tests_succeeded")
          .eq("id", translation_id)
          .maybeSingle();
        if (readError) {
          return { content: [{ type: "text", text: `Could not read: ${readError.message}` }], isError: true };
        }
        if (!row) continue; // deleted since the quiz started

        const { error } = await db
          .from("translations")
          .update({
            number_tests: row.number_tests + 1,
            number_tests_succeeded: row.number_tests_succeeded + (succeeded ? 1 : 0),
            last_tested: new Date().toISOString(),
          })
          .eq("id", translation_id);
        if (error) {
          return { content: [{ type: "text", text: `Could not update: ${error.message}` }], isError: true };
        }
      }
      return { content: [{ type: "text", text: `Recorded ${results.length} results.` }] };
    },
  );

  return server;
}

// --- Session store ---

type Session = { transport: StreamableHTTPServerTransport; server: McpServer };
const sessions = new Map<string, Session>();

// --- Express app ---

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const API_KEY = process.env.MCP_API_KEY;
if (!API_KEY) throw new Error("MCP_API_KEY env var is required");

const app = express();
app.use(express.json());

// CORS preflight — no auth required so browsers can probe
app.options("/mcp", (_req, res) => {
  res.set(CORS_HEADERS).status(204).end();
});

// Auth — applied after preflight, before all MCP routes
app.use("/mcp", (req, res, next) => {
  const token = req.headers["authorization"]?.replace("Bearer ", "");
  if (token !== API_KEY) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
});

// Inject Accept header so the MCP SDK doesn't 406 on Vibe's requests
app.use("/mcp", (req, _res, next) => {
  const accept = req.headers["accept"] ?? "";
  if (!accept.includes("text/event-stream") || !accept.includes("application/json")) {
    req.headers["accept"] = "application/json, text/event-stream";
  }
  next();
});

app.post("/mcp", async (req: Request, res: Response) => {
  res.set(CORS_HEADERS);

  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  let session = sessionId ? sessions.get(sessionId) : undefined;

  if (sessionId && !session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  if (!session) {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        sessions.set(id, session!);
      },
    });
    const server = buildMcpServer();
    await server.connect(transport);
    session = { transport, server };
  }

  await session.transport.handleRequest(req, res, req.body);
});

// No server-initiated stream. The spec requires 405 here: clients read 404 as "session expired".
app.get("/mcp", (_req, res) => {
  res.set(CORS_HEADERS).set("Allow", "POST, DELETE, OPTIONS").status(405).end();
});

app.delete("/mcp", async (req: Request, res: Response) => {
  res.set(CORS_HEADERS);
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  if (sessionId) {
    const session = sessions.get(sessionId);
    if (session) {
      await session.transport.handleRequest(req, res, req.body);
      sessions.delete(sessionId);
      return;
    }
  }
  res.status(404).json({ error: "Session not found" });
});

app.get("/health", (_req, res) => res.send("✓ Ok"));

// --- Start ---

const port = parseInt(process.env.PORT ?? "8000");
app.listen(port, "0.0.0.0", () => {
  console.log(`[server] translation-mcp running on http://0.0.0.0:${port}/mcp`);
});
