// The save_translation eval: dataset + task + scorers. Every run is a new experiment
// in Braintrust, tagged with the git commit, so runs can be compared in the dashboard.
//
// Run with:
//   npm run eval
//   RUNS=3 npm run eval   (each case 3 times)

import { readFileSync } from "node:fs";
import { Eval } from "braintrust";

import { runAgent } from "./task";
import { languagesScorer } from "./scorers/languages";
import { sentencesScorer } from "./scorers/sentences";
import { toolCallScorer } from "./scorers/toolCall";
import { translationScorer } from "./scorers/translation";
import type { AgentOutput, GoldenTestCase, ToolCall } from "./types";

const MODEL = process.env.OPENAI_MODEL ?? "gpt-6-luna";

const testCases: GoldenTestCase[] = JSON.parse(
  readFileSync(new URL("./datasets/golden.json", import.meta.url), "utf-8"),
);

Eval<string, AgentOutput, ToolCall | null>("Language Tutor", {
  data: () =>
    testCases.map((tc) => ({
      input: tc.input,
      expected: tc.expected_tool_call,
      metadata: { id: tc.id, difficulty: tc.difficulty, category: tc.category },
    })),

  task: (input) => runAgent(input, MODEL),

  scores: [toolCallScorer, languagesScorer, translationScorer, sentencesScorer],

  trialCount: Number(process.env.RUNS ?? 1),
  metadata: { model: MODEL },
});
