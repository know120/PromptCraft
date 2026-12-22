# Enable PromptCraft in any coding harness

PromptCraft is one deterministic review engine with thin wrappers per agent.
The wrappers only decide *where* the slash command lives and *how* it invokes
the engine. The review itself is identical everywhere.

There are two integration styles:

| Style | Harnesses | What you get |
| --- | --- | --- |
| Native plugin | OpenCode | `/prompt-review`, `/prompt-review all`, `/prompt-apply`, `/prompt-history`, optional model review and custom rule packs. |
| MCP server | Claude Code, Cursor, Codex, VS Code, JetBrains, Zed, Antigravity | Stdio MCP tools (`review_prompt`, `review_prompts`, `suggest_prompt`, `get_review_history`) with no shell wrapper. See [`packages/mcp/README.md`](../packages/mcp/README.md). |
| CLI wrapper | Codex, Claude Code, Gemini CLI, Cursor, Copilot, anything with a shell | A command or skill that runs `promptcraft review` and shows the report. Supports `--repo`, `--context`, `--rules`, and `--record`. |

## 1. Get PromptCraft from GitHub

The packages are not published to npm yet, so install them from a checkout:

```sh
git clone https://github.com/know120/PromptCraft.git ~/src/PromptCraft
cd ~/src/PromptCraft
npm install
npm run build
```

That build produces the two entry points the wrappers need:

| Path | What it is |
| --- | --- |
| `packages/opencode` | the OpenCode plugin (see [OpenCode](#opencode)) |
| `packages/cli/dist/cli.js` | the `promptcraft` CLI used by every other harness |

### Put `promptcraft` on your PATH (optional)

```sh
(cd ~/src/PromptCraft/packages/cli && npm link)   # after `npm run build`
promptcraft --version
```

Without linking, run the same commands as
`node ~/src/PromptCraft/packages/cli/dist/cli.js ...`.

Once `@promptcraft/cli` is published, `npm install -g @promptcraft/cli` (or
`npx -y @promptcraft/cli`) is equivalent, and the `--cli` overrides below are
no longer needed.

### What the CLI can do

```sh
promptcraft review "add rate limiting to src/api/login.ts"
promptcraft review --input prompt.txt
promptcraft review --json < prompt.txt
promptcraft review --summary "fix login"
promptcraft review --suggest "fix login"
```

| Command / option | Effect |
| --- | --- |
| `review [prompt]` | Print the Markdown report. Reads stdin when no prompt is given. |
| `--input <file>` | Read the prompt from a file. |
| `--json` | Print the full analysis (score, grade, findings, features, suggested prompt). |
| `--summary` | Print one line: `PromptCraft 31/100 (F) · top issue: ...`. |
| `--suggest` | Print only the suggested better prompt, ready to send. `--scaffold` is an alias. |
| `--max-findings <n>` | Findings shown in the report (default 8). |
| `--weak-threshold <n>` | Score below which a prompt is marked weak (`isWeak` in `--json`, default 85). |
| `install [harness]` | Write the wrapper files for a harness. |
| `print <harness>` | Print the wrapper files instead of writing them. |

`review` exits `0` even when the score is low, so a session is never blocked by
a bad prompt. For CI, parse `--json` and enforce your own threshold:

```sh
promptcraft review --json < prompt.txt | jq -e '.score >= 85'
```

## 2. Install a wrapper

```sh
promptcraft install --list
promptcraft install codex --global     # user-wide Codex skill
promptcraft install claude --global    # user-wide Claude Code command
promptcraft install gemini cursor      # in the current project
promptcraft install copilot            # in the current project
promptcraft install all --dir .        # every wrapper, project-scoped
```

By default files go into the current project so they can be reviewed and
committed. `--global` uses the user-wide location instead. Existing files are
left alone unless you add `--force`.

`--cli <command>` controls what the wrapper executes. The default is
`promptcraft`. From a GitHub checkout without `npm link`, install and wrap the
built CLI directly:

```sh
node ~/src/PromptCraft/packages/cli/dist/cli.js install codex --global \
  --cli "node /absolute/path/to/PromptCraft/packages/cli/dist/cli.js"
```

Use the absolute path inside `--cli`, because the wrapper runs from each
project's working directory. Once the CLI is published,
`--cli "npx -y @promptcraft/cli"` is the equivalent for people who have not
cloned the repository.

## 3. Harness by harness

### Codex

Codex uses **skills**; custom prompts under `~/.codex/prompts` were removed in
March 2026. The installer writes a skill that invokes the CLI and pastes its
report:

```sh
promptcraft install codex --global
```

That creates:

```text
~/.agents/skills/promptcraft/
├── SKILL.md
└── agents/openai.yaml
```

For a repository-scoped skill, omit `--global`; Codex scans `.agents/skills`
from the working directory up to the repository root, so committing it shares
the command with everyone on the project.

Use it by mentioning the skill explicitly:

```text
$promptcraft
Add rate limiting to src/api/login.ts. After 5 failed attempts from the same IP
within 10 minutes, return HTTP 429 with a Retry-After header.
```

Or type `/skills`, pick **PromptCraft**, and supply the prompt. Implicit
invocation is disabled on purpose: PromptCraft should never take over an
ordinary request.

After the report, the skill offers the suggested prompt. Say **apply** and Codex
sends it as your next message.

Codex reads skill changes automatically; restart it if the skill does not show
up. The old `~/.codex/skills` folder is legacy; use `~/.agents/skills`.

### OpenCode

OpenCode uses the native plugin, not the CLI wrapper. The plugin loads compiled
JavaScript, so build the checkout and point `plugins` at the package directory:

```jsonc
// ~/.config/opencode/opencode.json or the project's opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/home/you/src/PromptCraft/packages/opencode",
      "options": {
        "llm": "auto", // "auto" | "always" | "never"; "never" is heuristics only
        "llmThreshold": 85,
        "maxFindings": 8,
        "immediate": false
      }
    }
  ]
}
```

- Use an absolute path or `file:///home/you/src/PromptCraft/packages/opencode`;
  absolute paths avoid any question of what a relative path resolves against.
- The directory must contain `dist/index.js` and `dist/tui.js`. Rerun
  `npm run build` after pulling.
- The server part provides the commands; the `./tui` part opens the full report
  in a dialog as soon as a review finishes. Restart OpenCode
  (`opencode service restart`) after pulling so it loads the TUI part;
  `opencode reload` alone may not pick up a newly added `./tui` export.
- `opencode plugin list` should list `promptcraft`. If it does not, the path is
  wrong or the build is missing.
- OpenCode 1 needed a shim file such as
  `~/.config/opencode/plugins/promptcraft.ts` that re-exported the build. The V2
  `plugins` entry above replaces it; delete the shim so the plugin does not load
  twice.
- When `opencode-promptcraft` is published, `"package": "opencode-promptcraft"`
  works in place of the path.

Then use `/prompt-review <prompt>`, `/prompt-review all`, and `/prompt-apply`.
See [`packages/opencode/README.md`](../packages/opencode/README.md) for options
and report delivery.

The plugin is the only path that supports a model deep review and whole-session
reviews today. If you prefer the generic CLI wrapper, create an OpenCode
command that asks the agent to run `promptcraft review --input`, but you lose
those features.

### Claude Code

```sh
promptcraft install claude --global   # ~/.claude/commands/prompt-review.md
promptcraft install claude            # .claude/commands/prompt-review.md
```

Restart Claude Code and run:

```text
/prompt-review Add rate limiting to src/api/login.ts
```

The command uses `$ARGUMENTS`, runs the CLI through a quoted heredoc, and tells
Claude to paste the report without implementing the task.

### Gemini CLI

```sh
promptcraft install gemini --global   # ~/.gemini/commands/prompt-review.toml
promptcraft install gemini            # .gemini/commands/prompt-review.toml
```

Reload commands inside Gemini CLI:

```text
/commands reload
/prompt-review Add rate limiting to src/api/login.ts
```

The TOML command uses Gemini's `!{ ... }` shell injection, so the report is
produced before the model responds; `{{args}}` is shell-escaped by Gemini.

### Cursor

```sh
promptcraft install cursor --global   # ~/.cursor/commands/prompt-review.md
promptcraft install cursor            # .cursor/commands/prompt-review.md
```

Reload Cursor, then run `/prompt-review <prompt>` in Agent chat. Cursor passes
text after the command name to the agent as extra context; the command tells the
agent to run the CLI and paste the output.

### GitHub Copilot

```sh
promptcraft install copilot   # .github/prompts/prompt-review.prompt.md
```

In VS Code Chat, run `/prompt-review` and fill in the prompt field. Copilot
prompt files are workspace-scoped, so there is no `--global` form. Support in
other Copilot surfaces is limited; use the generic block below where prompt
files are unavailable.

### Antigravity (`agy`)

Antigravity discovers skills in `.agents/skills/` (project) or
`~/.gemini/config/skills/` (global):

```sh
promptcraft install agy --global   # ~/.gemini/config/skills/promptcraft/SKILL.md
promptcraft install agy            # .agents/skills/promptcraft/SKILL.md
```

Ask `agy` to review a prompt (or invoke `$promptcraft`). It runs
`promptcraft review --json` for the deterministic rating and findings, rewrites
weak prompts (`isWeak: true`) into a ready-to-apply prompt with no
`<placeholders>`, and executes that improved prompt directly when you reply
**apply**.

### Anything else with a shell

Ask the agent to run the CLI with the prompt on stdin. A reusable instruction
for `AGENTS.md`, `CLAUDE.md`, or any system prompt:

```md
## PromptCraft

When I ask you to review a prompt, do not implement it. Run:

    promptcraft review <<'PROMPTCRAFT'
    <the prompt, exactly as written>
    PROMPTCRAFT

Paste the report verbatim. If I ask to apply it, send the `### Suggested prompt`
block back as my next message, unchanged.
```

You can print the exact files the installer would write with:

```sh
promptcraft print codex
promptcraft print claude
promptcraft print gemini
promptcraft print cursor
promptcraft print copilot
```

## How every wrapper behaves

All CLI wrappers follow the same contract:

1. **Review only.** The agent must not start the task while reviewing it.
2. **Verbatim report.** The agent must not paraphrase, rescore, or add findings.
3. **Apply separately.** "Apply" sends the `### Suggested prompt` block as the
   next user message, so the implementation turn starts from a real prompt.
4. **Deterministic by default.** CLI wrappers do not call a model. The scoring
   and findings come from the shared rule engine.
5. **Suggest, then apply.** Every report ends with a `### Suggested prompt`
   block, and the wrapper offers to send it when you say "apply".

## Troubleshooting

- **`promptcraft: command not found`** — from a checkout, run
  `cd packages/cli && npm link` after `npm run build`, or reinstall the wrapper
  with `--cli "node /absolute/path/to/PromptCraft/packages/cli/dist/cli.js"`.
  If the CLI is published, install it globally or use
  `--cli "npx -y @promptcraft/cli"`.
- **OpenCode shows no PromptCraft commands** — confirm the `plugins` path points
  at `packages/opencode` (not the repository root), that `dist/index.js` exists
  because you ran `npm run build`, and that `opencode plugin list` shows
  `promptcraft`. Then restart OpenCode or run `opencode reload`.
- **Command missing after install** — restart the harness. Codex, Claude Code
  and Cursor load wrappers at startup; Gemini has `/commands reload`.
- **The agent implemented the task instead of reviewing** — make sure the
  wrapper still contains the "Do not implement the task" instruction. Reinstall
  with `--force`.
- **Files already exist** — the installer never overwrites without `--force`.
- **`--global` is rejected for Copilot** — Copilot prompt files are
  workspace-scoped; install into the repository.
