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

## Railway deployment

1. Push this repo to GitHub.
2. Create a new Railway project → **Deploy from GitHub repo**.
3. Railway auto-detects `package.json`, runs `npm install`, then `npm start`.
4. `railway.toml` sets the start command and health-check path (`/health`).
5. Railway injects `$PORT` automatically — the server reads it via `process.env.PORT`.
6. Copy the public Railway URL from the **Domains** panel.

## Mistral Vibe setup

**Connectors → Add Connector → Custom MCP Connector**

| Field | Value |
|---|---|
| URL | `https://<your-railway-domain>.up.railway.app/mcp` |
| Transport | Streamable HTTP |

Then ask Vibe: *"Use the ping tool with message hello"*.
