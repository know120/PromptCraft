# `@promptcraft/mcp` — PromptCraft MCP Server

Expose PromptCraft prompt review as standard **Model Context Protocol (MCP)**
tools over stdio, with zero external runtime dependencies.

Any MCP-capable harness (Claude Code, Claude Desktop, Cursor, Codex, Gemini CLI,
VS Code, JetBrains AI Assistant, Zed, Antigravity) can call the exact same
PromptCraft engine without running a shell command.

## Tools

| Tool | Purpose |
| --- | --- |
| `review_prompt` | Review one prompt (supports `repoRoot`, `files`, `rulePack`, `format`, and `recordHistory`). |
| `review_prompts` | Review multiple prompts as a session report with average score and weakest rewrite. |
| `suggest_prompt` | Return `{ score, grade, isWeak, suggestedPrompt }`. |
| `get_review_history` | Read cross-session review history and aggregate stats (`markdown` or `json`). |

## Configure in any MCP client

Build the repository first (`npm install && npm run build`), then register the
stdio server:

```json
{
  "mcpServers": {
    "promptcraft": {
      "command": "node",
      "args": ["/absolute/path/to/PromptCraft/packages/mcp/dist/server.js"]
    }
  }
}
```

Or if linked via `npm link`:

```json
{
  "mcpServers": {
    "promptcraft": {
      "command": "promptcraft-mcp"
    }
  }
}
```

## Development

```sh
npm run build
npm test
```
