# translation-bot MCP server

Node.js MCP server with Streamable HTTP transport, storing vocabulary in Supabase.

Tools: `ping`, `save_translation`, `get_cards` (flashcard UI via MCP Apps), `record_result`.

## Setup

1. Create a Supabase project and run `schema.sql` in its SQL editor.
2. Set `MCP_API_KEY`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env` (locally) and in Render.

## Local development

```bash
npm install
npx tsx watch --env-file=.env server.ts   # restarts on save
```

Server listens on `http://localhost:8000/mcp`.

Test with the FastMCP inspector:

```bash
npx fastmcp inspect server.ts
```

## Render deployment

1. Push this repo to GitHub.
2. Go to [render.com](https://render.com) → **New** → **Blueprint**.
3. Connect your GitHub repo — Render picks up `render.yaml` automatically.
4. Click **Apply** — Render runs `npm install` then `npm start`.
5. Render injects `$PORT` automatically — the server reads it via `process.env.PORT`.
6. Copy the public URL from the Render dashboard (e.g. `https://translation-bot.onrender.com`).

## Mistral Vibe setup

**Connectors → Add Connector → Custom MCP Connector**

| Field | Value |
|---|---|
| URL | `https://<your-render-service>.onrender.com/mcp` |
| Transport | Streamable HTTP |

Then ask Vibe: *"Use the ping tool with message hello"*.
