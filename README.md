# PromptCraft

Review what coding agents are about to be told, before they run.

Agents are remarkably capable and remarkably literal. A vague prompt leads to
guessing games, missed files, overlong work, and silent stops. PromptCraft checks
a prompt before it is sent, explains what is wrong, scores it, and produces a
stronger version you can send instead.

- **Deterministic first.** A dependency-free rule engine always runs; scores and
  findings come from inspectable heuristics.
- **Model deep review (optional).** When the heuristic score is low, or when
  explicitly asked, a model adds issues and rewrites the prompt. The LLM result
  is additive — it never replaces the heuristic score.
- **No surprise behavior.** Review happens through an explicit
  `/prompt-review` command. PromptCraft never intercepts or rewrites your
  messages automatically.

## Quick start

### OpenCode

The OpenCode plugin is the richest adapter. It is not on npm yet, so load it
from a GitHub checkout:

```sh
git clone https://github.com/know120/PromptCraft.git
cd PromptCraft
npm install
npm run build
```

Then point OpenCode at the built package directory:

```jsonc
// ~/.config/opencode/opencode.json or ./opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/PromptCraft/packages/opencode",
      "options": {
        "llm": "auto", // "auto" | "always" | "never"; "never" is heuristics only
        "llmThreshold": 85
      }
    }
  ]
}
```

Use an absolute path or `file:///absolute/path/to/PromptCraft/packages/opencode`.
The directory must contain `dist/index.js` and `dist/tui.js`, so rerun
`npm run build` after pulling. The server part provides the commands; the
`./tui` part opens each report in a dialog. Restart OpenCode
(`opencode service restart`) after pulling so it loads both parts, then check
that `opencode plugin list` shows `promptcraft`.

OpenCode 1 needed a shim such as `~/.config/opencode/plugins/promptcraft.ts`
that re-exported the build. The V2 `plugins` entry above replaces it — delete
the shim so the plugin is not loaded twice. When `opencode-promptcraft` is
published, `"package": "opencode-promptcraft"` works in place of the path.

The full harness walkthrough, including every CLI wrapper, is in
[`docs/enable-in-any-harness.md`](docs/enable-in-any-harness.md).

### Using it

```
> /prompt-review
Add rate limiting to src/api/login.ts. After 5 failed attempts from the same IP within 10 minutes, return HTTP 429 with a Retry-After header.

> Acceptance criteria:
> - The 6th attempt within the window returns 429
> - The counter resets after 10 minutes
> - npm test passes

> Run /prompt-apply to send the suggested prompt, or edit your prompt and resend it.
```

`/prompt-apply` sends the suggested prompt through the same session, so your
review history stays where you can see it.

### Reviewing a whole session

```
> /prompt-review all
```

Analyzes every prompt the user sent in the current session and posts a single
session report: an average score, then one section per prompt with its own
findings and suggested prompts. The suggested prompt of the weakest prompt is
stored, so `/prompt-apply` sends that one.

`/prompt-review all`, `/prompt-review --all`, and `/prompt-review -a` are
equivalent. PromptCraft records each prompt as it is sent, so the session
review still covers prompts that OpenCode has since compacted out of the
model-visible context. Prompts sent before PromptCraft was installed into a
session are only available while they remain in that context.

### Codex

Codex uses a skill backed by the shared `promptcraft` CLI. Install both from
GitHub:

```sh
git clone https://github.com/know120/PromptCraft.git
cd PromptCraft
npm install
npm run build
(cd packages/cli && npm link)      # puts `promptcraft` on your PATH
promptcraft install codex --global
```

Without `npm link`, call the built CLI directly:

```sh
node /absolute/path/to/PromptCraft/packages/cli/dist/cli.js install codex --global \
  --cli "node /absolute/path/to/PromptCraft/packages/cli/dist/cli.js"
```

Restart Codex, then review a prompt before sending it:

```text
$promptcraft
Add rate limiting to src/api/login.ts. After 5 failed attempts from the same IP
within 10 minutes, return HTTP 429 with a Retry-After header.
```

Or type `/skills`, choose **PromptCraft**, and supply the prompt. The installer
writes `~/.agents/skills/promptcraft/`; run it without `--global` inside a repo
to commit a project-scoped skill instead.

### Claude Code, Gemini CLI, Cursor, Copilot, Antigravity (`agy`)

The same CLI installs a native command or skill for each harness:

```sh
promptcraft install claude --global   # /prompt-review
promptcraft install gemini            # /prompt-review
promptcraft install cursor            # /prompt-review
promptcraft install copilot           # /prompt-review
promptcraft install agy --global      # $promptcraft (rewrites weak prompts & applies directly)
```

Run `promptcraft install --list` to see target paths, or read the full
walkthrough: [`docs/enable-in-any-harness.md`](docs/enable-in-any-harness.md).
That guide also covers any other harness that can run a shell command.

## What a report looks like

For the prompt:

```text
fix the login thing, it's broken, maybe improve it somehow
```

PromptCraft answers with a score, findings, and a suggested prompt:

```md
## PromptCraft — 31/100 (F)
`████░░░░░░░░  31/100`

### What to fix · 10 issues · 5 high impact

**1. No error output** · high impact
The prompt mentions a failure but does not include the error itself.
→ **Fix:** Paste the exact error message and stack trace, plus the command that produced them.

...

### What already works
- Long enough to carry the request.

### Suggested prompt
_Send this instead of your original prompt._

```text
## Task
Fix the login thing, it is broken, improve it somehow.

## Context
- Relevant files: locate the files this change touches and list them before editing.
...

## Done when
- [ ] The described behaviour works end to end.
- [ ] The existing tests and build checks pass.
```

## Commands

| Command | What it does |
| --- | --- |
| `/prompt-review <prompt>` | Runs the analysis, stores the last review for the session, posts the report. |
| `/prompt-review all` | Reviews every prompt the user sent in this session, posts a session report. |
| `/prompt-apply` | Sends the stored suggested prompt as the next user prompt. |

The commands are plugin options: `reviewCommand` (default `prompt-review`) and
`applyCommand` (default `prompt-apply`).

## Options

| Option | Default | Effect |
| --- | --- | --- |
| `llm` | `"auto"` | When to run the model review. |
| `model` | selected OpenCode model | Model for the deep review. |
| `reviewCommand` | `"prompt-review"` | Slash command used to review. |
| `applyCommand` | `"prompt-apply"` | Slash command used to apply the suggested prompt. |
| `llmThreshold` | `85` | Heuristic score under which `auto` runs the model. |
| `maxFindings` | `8` | Findings printed per report. |
| `immediate` | `false` | Advertise the report via a synthetic message immediately instead of queueing it for the next turn. Costs one assistant turn per report; default is to keep review turns out of the session. |

### About `immediate`

OpenCode has no display-only transcript message, so a plugin cannot print
something to the conversation without admitting it into the session, which starts
an assistant turn. PromptCraft therefore queues reports (`resume: false`).

The OpenCode TUI part reads the queued item and opens the full report in a
dialog as soon as the review finishes. The transcript keeps a one-line
`PromptCraft review · 85/100` reference. Clients without the TUI part (remote or
headless) see the queued report when the session next runs. Set `immediate: true`
to admit the synthetic message right away; the report is then prefixed with a
display-only instruction so the following turn stays informational.

## How the score is computed

Scoring is weighted rule coverage over the rules that apply to the prompt:

```
score = 100 * (1 - failedWeight / applicableWeight)
```

| Grade | Score |
| --- | --- |
| A | 90+ |
| B | 80–89 |
| C | 65–79 |
| D | 50–64 |
| F | < 50 |

## The rules

The built-in set covers context, clarity, verification, scope, and noise. Each
rule explains itself in the report (`detail` + `fix`) and is weighted in scoring.

| Area | Rule | Weight | Check |
| --- | --- | --- | --- |
| Context | `no-error-details` — No error output | 10 | bug reports paste the failure |
| Context | `too-short` — Too little to work with | 9 | prompt is substantive |
| Context | `no-context` — No code or file context | 9 | file / snippet / error / URL |
| Context | `no-reproduction` — No reproduction steps | 8 | bug reports |
| Context | `no-current-vs-expected` — Current vs expected | 6 | bug / refactor |
| Context | `no-environment` — No environment details | 3 | bug / setup |
| Clarity | `vague-task` — Vague goal | 8 | quality words |
| Clarity | `ambiguous-reference` — Ambiguous reference | 7 | pronouns / bare nouns |
| Clarity | `no-task-verb` — No requested action | 4 | action verb |
| Clarity | `question-without-intent` — Question without deliverable | 4 | questions |
| Verification | `no-acceptance` — No acceptance criteria | 8 | code tasks |
| Verification | `no-verification` — No verification step | 5 | code tasks |
| Verification | `no-output-format` — Unspecified output format | 4 | review / docs / question |
| Scope | `multi-task` — Too many tasks at once | 7 | 4+ actions |
| Scope | `no-constraints` — No boundaries | 5 | feature / refactor / performance / setup |
| Scope | `compound-request` — Compound request | 4 | multi-verb sentence |
| Scope | `too-long` — Buried request | 3 | > 400 words |
| Noise | `hedging` — Hedged requirements | 3 | maybe / if possible |
| Noise | `shouting` — Shouting | 2 | caps / emphasis |
| Noise | `filler` — Politeness padding | 1 | pleasantries |

## Architecture

```text
prompt  ──▶  features  ──▶  rules ──▶  findings ──▶ score ──▶ report + suggested prompt
   │                                                              │
   └── adapter ──▶  LLM review (optional, additive) ◀─────────┘
```

- `@promptcraft/core` — framework-agnostic engine. Zero runtime dependencies.
  Emits ESM TypeScript that NodeNext adapters can import directly.
- `@promptcraft/cli` — the `promptcraft` binary: review from stdin/args, JSON
  output, and installers for Codex, Claude Code, Gemini CLI, Cursor, and
  Copilot.
- `@promptcraft/codex` — Codex-flavored library helpers: `buildCodexPrompt`,
  `buildCodexReviewPrompt`, and `reviewWithCodex` on top of the shared engine.
- Adapters — OpenCode uses a native plugin; Codex, Claude Code, Gemini CLI,
  Cursor, and Copilot use a CLI-backed command or skill. Adapters implement a
  small provider interface and decide how the report is surfaced.

Core exports: `DEFAULT_WEAK_THRESHOLD`, `analyze`, `analyzePrompt`, `analyzePrompts`, `gradeFor`, `isWeakPrompt`, `suggestedPromptFor`, `extractFeatures`, `buildImprovedPrompt`, `formatReport`, `formatSessionReport`, `formatSummary`, `parseLlmReview`, `reviewPrompt`, `defaultRules`.

Codex adapter exports: `buildCodexPrompt`, `buildCodexReviewPrompt`, `reviewWithCodex`.

## Adding an adapter

```ts
import { analyze, formatReport } from "@promptcraft/core"

const analysis = await analyze(prompt, {
  llm: provider, // your agent-client-backed LlmProvider, or undefined
  llmMode: "auto", // "never" | "auto" | "always"
  llmThreshold: 85,
})

// analysis.score (0-100), analysis.grade, analysis.findings,
// analysis.strengths, analysis.improvedPrompt, analysis.llm
```

## Development

```sh
npm run build    # tsc -b
npm test         # vitest run
npm run typecheck
```

## Limitations & notes

- Rules are heuristic and English-first. Repo-aware checks verify referenced file
  paths and attached snippets when `--repo` / `--context` (or MCP/VS Code
  `repoRoot`) are passed.
- No automatic interception: the command is deliberately explicit.
- CLI wrappers (Codex, Claude Code, Gemini CLI, Cursor, Copilot, `agy`) and the
  MCP server are deterministic by default. The OpenCode plugin can add a model
  deep review and whole-session review.
- Custom JSON rule packs, cross-session history dashboards (`promptcraft history
  --html`), the MCP server (`packages/mcp`), and VS Code / JetBrains IDE
  integrations (`packages/vscode`, `docs/ide-integrations.md`) are available.
  See [`docs/future-features.md`](docs/future-features.md) for open questions.
- Model reviews use a generic JSON contract; provider-specific behaviour still
  needs verification per agent.
- Report delivery uses OpenCode's synthetic message mechanism. The TUI part opens
  the report in a dialog; clients without it show only the one-line reference
  until the queued report is delivered.

## License

MIT
