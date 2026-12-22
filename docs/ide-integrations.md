# IDE Integrations

PromptCraft supports both **VS Code** and **JetBrains** IDEs using the same
deterministic `@promptcraft/core` engine.

## VS Code

The `packages/vscode` extension provides native editor commands, a status bar
score indicator, a side-panel review webview with an **Apply to editor** button,
and a history dashboard webview.

See [`packages/vscode/README.md`](../packages/vscode/README.md) for commands,
keybindings, and settings.

You can also connect VS Code's MCP support directly to
[`@promptcraft/mcp`](../packages/mcp/README.md):

```json
{
  "servers": {
    "promptcraft": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/PromptCraft/packages/mcp/dist/server.js"]
    }
  }
}
```

## JetBrains IDEs (IntelliJ IDEA, WebStorm, PyCharm, GoLand, Rider)

### Option 1: MCP server (AI Assistant / Junie)

1. Build PromptCraft: `npm install && npm run build`.
2. In **Settings → Tools → AI Assistant → Model Context Protocol (MCP)**, add a
   stdio server:
   - **Command:** `node`
   - **Arguments:** `/absolute/path/to/PromptCraft/packages/mcp/dist/server.js`
3. Call `review_prompt`, `suggest_prompt`, or `get_review_history` from chat.

### Option 2: External Tool (any JetBrains edition, no AI plugin required)

1. Open **Settings → Tools → External Tools → +**.
2. Configure:
   - **Name:** `PromptCraft Review`
   - **Program:** `node`
   - **Arguments:** `/absolute/path/to/PromptCraft/packages/cli/dist/cli.js review --repo "$ProjectFileDir$" --record --source jetbrains "$SelectedText$"`
   - **Working directory:** `$ProjectFileDir$`
3. Assign a keyboard shortcut under **Settings → Keymap → External Tools → PromptCraft Review**.
4. Select any prompt text in a scratch file or markdown buffer and trigger the
   shortcut to see the full report in the Run tool window.

To inspect cross-session history as a dashboard from JetBrains:

```sh
promptcraft history --html --out history.html
```
