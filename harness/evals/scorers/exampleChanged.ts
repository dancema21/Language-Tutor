import type { Previous } from "../types";
import { grade, normalise, type ScorerInput } from "./shared";

// Only for cases that ask to change an example: both sentences must be new.
type Input = ScorerInput & { metadata?: Record<string, unknown> };

export const exampleChangedScorer = ({ output, metadata }: Input) => {
  const before = (metadata?.previous as Previous | undefined)?.args;
  if (!before) return null;
  const after = output.toolCall?.args;
  const changed = (key: string) => Boolean(after?.[key]) && normalise(after?.[key]) !== normalise(before[key]);
  return grade(
    "example_changed",
    changed("source_example") && changed("translated_example"),
    "the example sentence was not replaced",
  );
};
