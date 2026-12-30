import type { Args } from "../types";
import { grade, normalise, onArgs } from "./shared";

const pair = (args: Args) => `${normalise(args.source_language)} → ${normalise(args.target_language)}`;

export const languagesScorer = onArgs("languages", (args, expected) =>
  grade("languages", pair(args) === pair(expected), `expected ${pair(expected)}, got ${pair(args)}`),
);
