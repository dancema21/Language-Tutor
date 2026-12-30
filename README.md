# translation-bot

A language-learning assistant.

| Folder | What it is | Status |
|---|---|---|
| `mcp-server/` | MCP server that saves translations to Supabase, deployed on Render | Working |
| `harness/` | Telegram bot and agent loop on Cloudflare Durable Objects | Replies with a model and saves through the MCP server |

## MCP server

Node.js, Streamable HTTP transport. Tools: `ping`, `save_translation`, `search_translations`, `update_translation_stats`.

Set `MCP_API_KEY`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `mcp-server/.env` (locally) and in Render.

### Local development

```bash
cd mcp-server
npm install
npx tsx watch --env-file=.env server.ts
```

The server listens on `http://localhost:8000/mcp` and expects `Authorization: Bearer <MCP_API_KEY>`.

### Deployment

Render reads `render.yaml`, which builds from `mcp-server/`. Pushing to `main` deploys.

### Connecting a client

| Field | Value |
|---|---|
| URL | `https://<your-render-service>.onrender.com/mcp` |
| Transport | Streamable HTTP |
| Authentication | Bearer token: your `MCP_API_KEY` |

## Harness

Telegram webhook → Durable Object (`AIChatAgent`, one per chat) → OpenAI. `src/agent-core.ts` has no Cloudflare code, so it can be tested on its own.

```bash
cd harness
npm install
# create .dev.vars with TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET,
# ALLOWED_TELEGRAM_IDS, OPENAI_API_KEY, MCP_URL, MCP_API_KEY
npm run dev                      # http://localhost:8787
```

In a second terminal, expose it with `cloudflared tunnel --url http://localhost:8787`, then register the webhook with the URL it prints:

```bash
set -a; source .dev.vars; set +a
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  --data-urlencode "url=https://<tunnel-host>/telegram" \
  --data-urlencode "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```
