# `promptcraft-vscode` — PromptCraft for VS Code

A lightweight VS Code extension exposing the shared `@promptcraft/core` engine
right inside the editor.

## Commands

| Command | Shortcut | What it does |
| --- | --- | --- |
| `PromptCraft: Review Selection` | `Ctrl+Alt+R` / `Cmd+Alt+R` | Reviews the selection (or active document) in a side webview panel with repo-aware path verification. |
| `PromptCraft: Review Prompt...` | — | Opens an input box and reviews what you type. |
| `PromptCraft: Apply Suggested Prompt` | — | Replaces the current selection with the suggested rewrite from the last review. |
| `PromptCraft: Show Review History` | — | Opens the cross-session review history dashboard webview. |

## Settings

- `promptcraft.weakThreshold` (default `85`)
- `promptcraft.maxFindings` (default `8`)
- `promptcraft.rulesFile` (optional JSON rule-pack path)
- `promptcraft.recordHistory` (default `false`)
- `promptcraft.historyFile` (optional JSONL history path)

## Local development

From the repository root:

```sh
npm install
npm run build
```

Press **F5** in VS Code with `packages/vscode` open (or package with `vsce`).
See [`docs/ide-integrations.md`](../../docs/ide-integrations.md) for JetBrains
setup as well.
