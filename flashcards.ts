import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { db } from "./db.ts";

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

// Counting is read-then-write, so run the updates one at a time.
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

export function registerFlashcards(server: McpServer) {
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
      // Never tested first, then lowest success rate, then tested longest ago.
      let query = db
        .from("translations")
        .select("*")
        .order("success_rate", { ascending: true, nullsFirst: true })
        .order("last_tested", { ascending: true, nullsFirst: true })
        .limit(count);
      if (target_language) query = query.ilike("target_language", target_language);

      const { data: cards, error } = await query;
      if (error) {
        return { content: [{ type: "text", text: `Could not load cards: ${error.message}` }], isError: true };
      }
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
        id: z.string().uuid().describe("The card's id, as returned by get_cards"),
        correct: z.boolean(),
      },
    },
    async ({ id, correct }) =>
      serialize(async () => {
        const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

        const { data: card, error: readError } = await db
          .from("translations")
          .select("number_tests, number_tests_succeeded")
          .eq("id", id)
          .maybeSingle();
        if (readError || !card) return fail(readError?.message ?? "Card not found.");

        const tests = card.number_tests + 1;
        const succeeded = card.number_tests_succeeded + (correct ? 1 : 0);
        const { error } = await db
          .from("translations")
          .update({ number_tests: tests, number_tests_succeeded: succeeded, last_tested: new Date().toISOString() })
          .eq("id", id);
        if (error) return fail(error.message);

        return { content: [{ type: "text" as const, text: `Recorded: ${succeeded} of ${tests} correct.` }] };
      }),
  );
}
