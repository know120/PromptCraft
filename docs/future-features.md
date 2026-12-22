# Future features

Planned work for PromptCraft, kept here as a reference before implementation.

## Shipped

- **OpenCode adapter** — `/prompt-review <prompt>`, `/prompt-review all`,
  `/prompt-apply`; plugin options (`llm`, `model`, commands, `llmThreshold`,
  `maxFindings`, `immediate`); LLM provider via OpenCode generation.
- **Codex adapter** — `buildCodexPrompt`, `buildCodexReviewPrompt`, and
  `reviewWithCodex`, plus a repository- or user-scoped Codex skill
  (`$promptcraft`) backed by the CLI.
- **CLI and harness installers** — `promptcraft review` with stdin, JSON,
  summary, and suggested-prompt output; `promptcraft install` writes native wrappers for
  Codex, Claude Code, Gemini CLI, Cursor, and GitHub Copilot. See
  `docs/enable-in-any-harness.md`.

- **Repo-aware context** — optional `PromptContext` (`files`, `attachments`,
  `existingPaths`) in `@promptcraft/core`, `missing-file` rule, symbol
  matching against attached snippets, and `--repo` / `--context` flags in the CLI
  (also exposed via MCP and VS Code).
- **Custom rule packs** — declarative JSON rule-pack validation and compilation
  (`validateRulePack`, `compileRulePack`, `resolveRules`), `.promptcraft.json`
  auto-discovery, `promptcraft review --rules <file>`, `promptcraft rules
  list|validate`, and OpenCode `options.rules`.
- **Review history** — cross-session JSONL history storage and aggregation
  (`createHistoryEntry`, `computeHistoryStats`, `formatHistoryReport`,
  `formatHistoryHtml`), `promptcraft review --record|--history`,
  `promptcraft history [--json|--html --out]`, OpenCode `/prompt-history`, and
  MCP `get_review_history`.
- **MCP adapter** — dependency-free `@promptcraft/mcp` stdio server exposing
  `review_prompt`, `review_prompts`, `suggest_prompt`, and `get_review_history`.
- **IDE integrations** — `packages/vscode` extension (review selection/input,
  apply rewrite, status bar score, history dashboard webview) and JetBrains
  MCP / External Tools guide (`docs/ide-integrations.md`).

## Open questions

- Whether model reviews should ever replace heuristics (currently additive only).
- How much weight personalization should have as rules accumulate.
- Whether CLI wrappers should offer an opt-in model review once a provider can be
  configured without an agent-specific SDK.
