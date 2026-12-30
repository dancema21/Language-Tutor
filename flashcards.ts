import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { sheets_v4 } from "@googleapis/sheets";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";

const RESOURCE_URI = "ui://translation-bot/flashcard.html";

// The widget runs in a sandbox that can't load external scripts, so the MCP Apps
// client library is inlined into the page and exposed as globalThis.ExtApps.
const bundle = readFileSync(
  createRequire(import.meta.url).resolve("@modelcontextprotocol/ext-apps/app-with-deps"),
  "utf8",
).replace(/export\{([^}]+)\};?\s*$/, (_match, names: string) => {
  const entries = names.split(",").map((name) => {
    const [local, exported] = name.split(" as ");
    return `${(exported ?? local).trim()}:${local.trim()}`;
  });
  return `globalThis.ExtApps={${entries.join(",")}};`;
});

const html = readFileSync(new URL("./flashcard.html", import.meta.url), "utf8").replace(
  "/*__EXT_APPS_BUNDLE__*/",
  () => bundle,
);

// Columns A–J of the sheet:
// timestamp | source_language | target_language | source_text | translation |
// source_example | translated_example | number_tests | number_tests_succeeded | last_tested
type Card = {
  id: string; // the row's timestamp
  source_language: string;
  target_language: string;
  source_text: string;
  translation: string;
  source_example: string;
  translated_example: string;
  number_tests: number;
  number_tests_succeeded: number;
  last_tested: string;
};

function toCard(row: unknown[]): Card {
  const text = (i: number) => String(row[i] ?? "");
  return {
    id: text(0),
    source_language: text(1),
    target_language: text(2),
    source_text: text(3),
    translation: text(4),
    source_example: text(5),
    translated_example: text(6),
    number_tests: Number(row[7] ?? 0) || 0,
    number_tests_succeeded: Number(row[8] ?? 0) || 0,
    last_tested: text(9),
  };
}

// Never tested first, then lowest success rate, then tested longest ago.
function byPriority(a: Card, b: Card) {
  const rate = (c: Card) => (c.number_tests ? c.number_tests_succeeded / c.number_tests : -1);
  return rate(a) - rate(b) || a.last_tested.localeCompare(b.last_tested);
}

// Updates are read-then-write, so run them one at a time.
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

export function registerFlashcards(server: McpServer, sheets: sheets_v4.Sheets, spreadsheetId: string) {
  const readRows = async () =>
    (await sheets.spreadsheets.values.get({ spreadsheetId, range: "Sheet1!A:J" })).data.values ?? [];

  registerAppResource(server, "Flashcard", RESOURCE_URI, {}, async () => ({
    contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: html }],
  }));

  registerAppTool(
    server,
    "get_cards",
    {
      title: "Flashcards",
      description:
        "Quiz the user on saved translations. Shows interactive flashcards where the app supports them: " +
        "in that case do not list the cards or their answers in your reply. Otherwise, ask one card at a time, " +
        "wait for the answer, then call record_result.",
      inputSchema: {
        count: z.number().int().min(1).max(20).default(5).describe("How many cards"),
        target_language: z.string().optional().describe("Only cards translated into this language, e.g. 'fr'"),
      },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: RESOURCE_URI } },
    },
    async ({ count, target_language }) => {
      const cards = (await readRows())
        .slice(1) // header
        .map(toCard)
        .filter((c) => c.id && c.source_text && c.translation)
        .filter((c) => !target_language || c.target_language.toLowerCase() === target_language.toLowerCase())
        .sort(byPriority)
        .slice(0, count);
      return {
        content: [{ type: "text", text: JSON.stringify({ cards }) }],
        structuredContent: { cards },
      };
    },
  );

  server.registerTool(
    "record_result",
    {
      title: "Record quiz result",
      description: "Record whether the user knew a flashcard. Call once per answered card.",
      inputSchema: {
        id: z.string().describe("The card's id, as returned by get_cards"),
        correct: z.boolean(),
      },
    },
    async ({ id, correct }) =>
      serialize(async () => {
        const rows = await readRows();
        const index = rows.findIndex((row, i) => i > 0 && row[0] === id);
        if (index < 0) {
          return { content: [{ type: "text" as const, text: "Card not found." }], isError: true };
        }
        const card = toCard(rows[index]!);
        const tests = card.number_tests + 1;
        const succeeded = card.number_tests_succeeded + (correct ? 1 : 0);
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `Sheet1!H${index + 1}:J${index + 1}`,
          valueInputOption: "RAW",
          requestBody: { values: [[tests, succeeded, new Date().toISOString()]] },
        });
        return { content: [{ type: "text" as const, text: `Recorded: ${succeeded} of ${tests} correct.` }] };
      }),
  );
}
