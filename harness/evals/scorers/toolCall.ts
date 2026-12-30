import { grade, type ScorerInput } from "./shared";

export const toolCallScorer = ({ output, expected }: ScorerInput) => {
  const got = output.toolCall?.name ?? "no tool";
  const wanted = expected?.name ?? "no tool";
  return grade("tool_call", got === wanted, `expected ${wanted}, got ${got}`);
};
