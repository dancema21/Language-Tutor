# translation-bot

A language-learning assistant.

| Folder | What it is | Status |
|---|---|---|
| `mcp-server/` | MCP server that saves translations to Supabase, deployed on Render | Working |
| `harness/` | Telegram bot and agent loop on Cloudflare Durable Objects | Not started |

## MCP server

Node.js, Streamable HTTP transport. Tools: `ping`, `save_translation`.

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
