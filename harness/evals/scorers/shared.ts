import type { AgentOutput, Args, ToolCall } from "../types";

export type ScorerInput = { output: AgentOutput; expected: ToolCall | null };
export type Score = { name: string; score: number; metadata?: { reason: string } };

// Ignores case, accents and punctuation.
export const normalise = (text: unknown) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim();

export const grade = (name: string, ok: boolean, reason: string): Score => ({
  name,
  score: ok ? 1 : 0,
  ...(!ok && { metadata: { reason } }),
});

// For scorers about tool arguments: skipped (null) when no tool call was expected,
// and 0 when an expected call is missing.
export const onArgs =
  (name: string, score: (args: Args, expected: Args) => Score | Promise<Score>) =>
  async ({ output, expected }: ScorerInput): Promise<Score | null> => {
    if (!expected) return null;
    if (output.toolCall?.name !== expected.name) return grade(name, false, "expected tool call is missing");
    return score(output.toolCall.args, expected.args);
  };
