import { grade, normalise, onArgs } from "./shared";

export const translationScorer = onArgs("translation", (args, expected) => {
  const accepted = [expected.translation ?? []].flat();
  const ok = accepted.map(normalise).includes(normalise(args.translation));
  return grade("translation", ok, `got "${args.translation}", accepted: ${accepted.join(", ")}`);
});
