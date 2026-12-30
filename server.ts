import express from "express";
import { sheets, auth } from "@googleapis/sheets";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { randomUUID } from "node:crypto";
import { registerFlashcards } from "./flashcards.ts";
import { z } from "zod";
import type { Request, Response } from "express";

// --- Google Sheets ---

const { GOOGLE_SERVICE_ACCOUNT_KEY, SPREADSHEET_ID } = process.env;
if (!GOOGLE_SERVICE_ACCOUNT_KEY || !SPREADSHEET_ID) {
  throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY and SPREADSHEET_ID env vars are required");
}

const key = JSON.parse(Buffer.from(GOOGLE_SERVICE_ACCOUNT_KEY, "base64").toString("utf8"));
const sheetsClient = sheets({
  version: "v4",
  auth: new auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  }),
});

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
        "Log a translation to the Google Sheet. Call this after translating something for the user.",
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
      await sheetsClient.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: "Sheet1!A:G",
        valueInputOption: "RAW", // store text as-is, never as a formula
        requestBody: {
          values: [
            [
              new Date().toISOString(),
              input.source_language,
              input.target_language,
              input.source_text,
              input.translation,
              input.source_example,
              input.translated_example,
            ],
          ],
        },
      });
      return { content: [{ type: "text", text: "Translation saved." }] };
    },
  );

  registerFlashcards(server, sheetsClient, SPREADSHEET_ID!);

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
