# Language Tutor

An AI agent for learning languages, used from Telegram. Ask for a translation, review it with an example sentence, save it with one tap, and practise your saved words with flashcards.

- **Human in the loop:** the model can only *propose* a save. Nothing is written until you tap **Save**.
- **One MCP server, several clients:** the same tools work from the Telegram agent and from apps such as claude.ai.
- **Measured:** a golden dataset with code scorers and an LLM judge, tracked in Braintrust.

```mermaid
flowchart LR
    U[Telegram app] <--> T[Telegram servers]
    T <-- webhook --> H["Harness<br/>Cloudflare Worker + Durable Object"]
    H --> O[OpenAI]
    H -- MCP --> M["MCP server<br/>Render"]
    C[claude.ai and other clients] -- MCP --> M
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

**Trade-offs.** The window counts messages, not tokens, and older turns are dropped without a summary. This is enough for short, independent translation requests. Multi-turn evals would be needed to tune the window size.

### Run locally

Create `harness/.dev.vars`:

```
TELEGRAM_BOT_TOKEN=      # from @BotFather
TELEGRAM_WEBHOOK_SECRET= # any random string: openssl rand -hex 32
ALLOWED_TELEGRAM_IDS=    # your numeric Telegram ID, comma-separated for several
OPENAI_API_KEY=
MCP_URL=                 # https://<your-render-service>.onrender.com/mcp
MCP_API_KEY=             # the key set on the MCP server
BRAINTRUST_API_KEY=      # evals only
```

```bash
cd harness
npm install
npm run dev                                       # http://localhost:8787
cloudflared tunnel --url http://localhost:8787    # in a second terminal
```

Then point Telegram at the public address:

```bash
set -a; source .dev.vars; set +a
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  --data-urlencode "url=https://<public-host>/telegram" \
  --data-urlencode "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

To find your ID, send the bot a message: the logs show `Ignored message from user <id>`.

A bot has a single webhook, so pointing it at your machine takes the deployed bot offline. Use a second bot for development.

### Deploy

```bash
npm run deploy
npx wrangler secret put <NAME>   # once per variable above, except BRAINTRUST_API_KEY
```

Register the webhook once with the `workers.dev` address. Pushing to GitHub does not deploy the harness.

## MCP server

Node.js server using Streamable HTTP, protected by a bearer token, storing data in a Supabase `translations` table.

| Tool | Purpose | Given to the Telegram model |
|---|---|---|
| `save_translation` | Save a word, its translation and example sentences | As a proposal only |
| `search_translations` | Find saved words for a language: most recent or most relevant | No, called by code |
| `update_translation_stats` | Record flashcard results in one batch | No, called by code |
| `ping` | Connectivity check | No |

**Most relevant** means never tested first, then lowest success rate, then longest since tested.

### Run locally

Set `MCP_API_KEY`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `mcp-server/.env`.

```bash
cd mcp-server
npm install
npx tsx watch --env-file=.env server.ts   # http://localhost:8000/mcp
```

### Deploy

Render reads `render.yaml`, builds from `mcp-server/` and deploys on each push to `main`. Set the same three variables in the Render dashboard.

### Connect a client

| Field | Value |
|---|---|
| URL | `https://<your-render-service>.onrender.com/mcp` |
| Transport | Streamable HTTP |
| Authentication | Bearer token: your `MCP_API_KEY` |

Other clients call `save_translation` directly, so set their own tool approval if you want a confirmation there.

## Evals

They check one behaviour: does a request lead to the right `save_translation` proposal, or to no tool call? The tools are fakes, so nothing is saved.

| Scorer | Method | Checks |
|---|---|---|
| `tool_call` | Code | The expected tool was called, or none |
| `languages` | Code | Source and target language codes |
| `translation` | Code | The translation is in the accepted list, ignoring case and accents |
| `sentences` | LLM judge | The example uses the word, reads naturally and matches its translation |

The dataset is `evals/datasets/golden.json`: direct words, phrases, idioms and messages that must not trigger a tool.

```bash
cd harness
npm run eval          # one experiment in Braintrust, with model calls traced
RUNS=3 npm run eval   # each case three times
npm run eval:judge    # check that the judge rejects bad examples
```

`evals/task.ts` holds a copy of the `save_translation` definition. Keep it in step with the MCP server.

## Known limitations

- Words shared by Italian and Spanish can be detected as Spanish.
- The `translation` scorer ignores accents, so it can accept a different word.
- Evals do not cover flashcards yet, and there are no unit tests.
- One shared API key and a single user: saved words are not separated per user.
- A free Render service sleeps when idle, so the first save or quiz can be slow.
