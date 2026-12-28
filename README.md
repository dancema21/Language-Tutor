# translation-bot MCP server

FastMCP (Node.js) server with Streamable HTTP transport. Exposes one tool: `ping`.

## Local development

```bash
npm install
npm run dev        # tsx watch — restarts on save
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
