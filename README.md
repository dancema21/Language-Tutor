# Language Tutor

An AI agent for learning languages, used from Telegram. Ask for a translation, review it with an example sentence, save it with one tap, and practise your saved words with flashcards.

- **Tools:** the model has two, `save_translation` to propose a save and `start_flashcards` to start a practice session.
- **Context management:** up to 200 messages are kept per chat, and only the last 20 are sent to the model.
- **Human in the loop:** the model can only *propose* a save. Nothing is written until you tap **Save**.
- **One MCP server, several clients:** the same tools work from the Telegram agent and from apps such as Vibe from Mistral.
- **Evals and scorers:** a golden dataset graded by four code scorers and one LLM judge, tracked in Braintrust.

<p align="center">
  <img src="docs/demo.gif" width="320" alt="Demo of the Telegram bot: saving a translation, a flashcard session, then changing an example sentence before saving">
</p>

```mermaid
flowchart LR
    U[Telegram app] <--> T[Telegram servers]
    T <-- webhook --> H["Harness<br/>Cloudflare Worker + Durable Object"]
    H --> O[OpenAI]
    H -- MCP --> M["MCP server<br/>Render"]
    C[Mistral Vibe and other clients] -- MCP --> M
    M --> S[(Supabase)]
    E[Evals] --> O
    E --> B[Braintrust]
```

| Folder | Contents |
|---|---|
| `harness/` | The agent behind the Telegram bot |
| `harness/evals/` | Dataset, scorers and eval runner |
| `mcp-server/` | MCP server for the saved vocabulary |

## Telegram bot

What you can do in the chat.

**Translate and save.** Send something like `manger en italien`. The bot shows the word, its translation and an example sentence, with **Save** and **Discard** buttons. The card then shows the result.

**Flashcards.** Send something like `5 translations for italian`.

- The language you practise is always the answer, whichever way the word was saved.
- The front shows the word and its example sentence. **Reveal** shows both translations.
- Rate each card **Knew it** or **Again**, or **Stop** at any time.
- At the end you get your score and the words to retrain.

**Chat.** Anything else gets a normal reply.

The bot is private: it only answers the Telegram user IDs you allow.

## Harness

The agent loop, on Cloudflare Workers with the [Agents SDK](https://developers.cloudflare.com/agents/) and the AI SDK. There is one Durable Object per chat, holding the message history, the pending save and the flashcard session.

| File in `harness/src/` | Role |
|---|---|
| `index.ts` | Telegram webhook: checks the secret and the sender, then routes to the chat |
| `tutor-agent.ts` | The Durable Object: turns, confirmations and flashcard sessions |
| `agent-core.ts` | The model call, with no Cloudflare or Telegram code, so evals can run it |
| `system-prompt.ts` | Instructions for the model |
| `mcp.ts` | MCP client, and which tools the model may see |
| `flashcards.ts` | The flashcard tool and card logic |
| `card.ts`, `telegram.ts` | Message formatting and Telegram API calls |

**Tools the model sees**

| Tool | What calling it does |
|---|---|
| `save_translation` | Stores a proposal and shows the confirmation card. It does not save |
| `start_flashcards` | Starts a session. Cards are then driven by buttons, with no model calls |

### Context management

The model has no memory, so each call rebuilds its context from what the chat's Durable Object stores.

| Layer | Behaviour | Where |
|---|---|---|
| **Storage** | The history is persisted in the Durable Object's SQLite, up to 200 messages per chat. It survives restarts and deploys | `tutor-agent.ts` |
| **Window** | Only the last 20 messages are sent, with the system prompt and the tool definitions | `agent-core.ts` |
| **Safe trimming** | The cut is made on stored messages, before conversion to model format, so a tool call is never separated from its result | `agent-core.ts` |

**Kept out of the model's context**

- **Flashcards:** cards and button taps make no model calls. Only a one-line summary is added when a session ends.
- **Save or Discard:** only the outcome is added to the history.
- **Pending save and flashcard session:** stored under their own keys, apart from the chat history.

## MCP server

Node.js server using Streamable HTTP, protected by a bearer token, storing data in a Supabase `translations` table.

| Tool | Purpose | Given to the Telegram model |
|---|---|---|
| `save_translation` | Save a word, its translation and example sentences | As a proposal only |
| `search_translations` | Find saved words for a language: most recent or most relevant | No, called by code |
| `update_translation_stats` | Record flashcard results in one batch | No, called by code |
| `ping` | Connectivity check | No |

**Most relevant** means never tested first, then lowest success rate, then longest since tested.

## Evals

They check one behaviour: does a request lead to the right `save_translation` proposal, or to no tool call? The tools are fakes, so nothing is saved.

| Scorer | Method | Checks |
|---|---|---|
| `tool_call` | Code | The expected tool was called, or none |
| `languages` | Code | Source and target language codes |
| `translation` | Code | The translation is in the accepted list, ignoring case and accents |
| `example_changed` | Code | When asked to change the example, both sentences are new |
| `sentences` | LLM judge | The example uses the word, reads naturally and matches its translation |

The dataset is `evals/datasets/golden.json`: direct words, phrases, idioms, a follow-up asking to change the example, and messages that must not trigger a tool.

### Model comparison

Which model should run the agent? Same prompt, tools, judge (`gpt-6.2-sol`) and 21 cases, each run 5 times.

| Model | Size (parameters) | Price per 1M tokens (input / output) | `tool_call` | `languages` | `translation` | `example_changed` | `sentences` | Average | Time per case |
|---|---|---|---|---|---|---|---|---|---|
| `gpt-6-luna` | not disclosed | $0.10 / $0.50 | 100% | 100% | 100% | 100% | 98% | 99.6% | 1.8 s |
| `mistral-medium-3-5` (Medium 3.5) | 128B | $1.50 / $7.50 | 95% | 100% | 100% | 100% | 96% | 98.2% | 0.8 s |
| `mistral-small-2603` (Small 4) | 119B, 6B active | $0.15 / $0.60 | 95% | 92% | 83% | 100% | 82% | 90.5% | 1.6 s |
| `ministral-8b-2512` | 8B | $0.15 / $0.15 | 100% | 88% | 94% | 100% | 70% | 90.4% | 1.6 s |
| `ministral-3b-2512` | 3B | $0.10 / $0.10 | 84% | 69% | 76% | 100% | 43% | 74.3% | 1.1 s |
| `ministral-14b-2512` | 14B | $0.20 / $0.20 | 95% | 78% | 89% | 0% | 76% | 67.5% | 1.4 s |

**`gpt-6-luna` runs the bot.** Mistral Medium 3.5 came closest, but costs more and proposed saving a thank-you message (*"merci, c'est très clair"*) as a translation. The smaller models failed in ways a learner would notice:

- Reversing the language direction, for example reading *"manger en italien"* as English on 8B and 14B.
- Changing the meaning: *"j'ai hâte"* (I can't wait) became *"ho fretta"* (I'm in a hurry) on 8B.

**One prompt fix, found by the evals:** Ministral often asked *"Would you like to save this?"* instead of calling the tool. After telling the model never to ask, `tool_call` rose from 90% to 100% on 8B and from 76% to 84% on 3B.

Read the numbers with care: the prompt was tuned on `gpt-6-luna`, the set is small, `example_changed` is a single case yet counts for a fifth of the average, and a missing tool call also scores zero on the argument and sentence scorers. Times are indicative and not strictly comparable: Medium 3.5 and Small 4 ran one case at a time (`CONCURRENCY=1`), the others in parallel. To run another model: `MODEL=ministral-8b-2512 RUNS=5 npm run eval`.

`evals/task.ts` holds a copy of the `save_translation` definition. Keep it in step with the MCP server.
