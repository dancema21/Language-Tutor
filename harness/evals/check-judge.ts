// Run with: npm run eval:judge
import { judge } from "./scorers/sentences";

// Deliberately bad examples: the judge must not pass them.
async function main() {
  const base = { source_language: "fr", target_language: "it", source_text: "manger", translation: "mangiare" };
  const bad = {
    "word missing": { ...base, source_example: "Il fait beau.", translated_example: "Fa bel tempo." },
    "different meaning": { ...base, source_example: "Je veux manger.", translated_example: "Voglio dormire." },
    "swapped languages": { ...base, source_example: "Voglio mangiare.", translated_example: "Je veux manger." },
  };
  for (const [name, args] of Object.entries(bad)) {
    const { score, metadata } = await judge(args);
    console.log(`${score === 0 ? "ok  " : "FAIL"} ${name}: ${metadata.reason}`);
  }
}

await main();
