#!/usr/bin/env node
import { realpathSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import process from "node:process"
import type { Readable } from "node:stream"
import { fileURLToPath } from "node:url"
import {
  analyze,
  compileRulePack,
  computeHistoryStats,
  createHistoryEntry,
  defaultRules,
  formatHistoryHtml,
  formatHistoryReport,
  formatReport,
  formatSummary,
} from "@promptcraft/core"
import { loadConfig, loadRulePackFile } from "./config.js"
import { loadRepoContext } from "./context.js"
import {
  appendHistoryEntry,
  clearHistory,
  defaultHistoryPath,
  readHistoryEntries,
} from "./history.js"
import {
  DEFAULT_CLI,
  HARNESSES,
  describeHarnesses,
  installHarness,
  isHarness,
  renderTemplate,
  type Harness,
  type InstallResult,
} from "./install.js"

export class UsageError extends Error {}

export type Command =
  | {
      name: "review"
      text?: string
      input?: string
      json: boolean
      suggest: boolean
      summary: boolean
      maxFindings?: number
      weakThreshold?: number
      repo?: string
      contextFiles: string[]
      rules?: string
      record: boolean
      historyFile?: string
      source?: string
      help: boolean
    }
  | {
      name: "history"
      json: boolean
      html: boolean
      out?: string
      limit?: number
      source?: string
      since?: string
      file?: string
      clear: boolean
      help: boolean
    }
  | {
      name: "rules"
      action: "list" | "validate"
      file?: string
      help: boolean
    }
  | {
      name: "install"
      harnesses: Harness[]
      list: boolean
      global: boolean
      force: boolean
      root?: string
      cli: string
      help: boolean
    }
  | { name: "print"; harness: Harness; cli: string }
  | { name: "help" }
  | { name: "version" }

const HELP = `PromptCraft — review a prompt before a coding agent runs it.

Usage:
  promptcraft review [prompt] [options]
  promptcraft history [options]
  promptcraft rules <list|validate <file>>
  promptcraft install [harness ...] [options]
  promptcraft print <harness> [--cli <command>]

Review options:
  --text <prompt>       Prompt to review (useful for scripts)
  --input <file>        Read the prompt from a file
  --repo <dir>          Verify referenced file paths against a repo directory
  --context <file>      Attach a file for repo-aware context (repeatable)
  --rules <file>        Load a custom JSON rule-pack file
  --record              Append this review to cross-session history
  --history <file>      History JSONL path (implies --record on review)
  --source <name>       Tag the recorded review source (default: cli)
  --json                Print the raw analysis as JSON
  --suggest             Print only the suggested better prompt
  --scaffold            Alias for --suggest (kept for compatibility)
  --summary             Print a one-line verdict
  --max-findings <n>    Findings shown in the report (default 8)
  --weak-threshold <n>  Score below which a prompt is marked weak (default 85)
  --help                Show this help

History options:
  --file <path>         History JSONL path (default: ~/.promptcraft/history.jsonl)
  --limit <n>           Show only the most recent n reviews
  --source <name>       Filter by source (cli, opencode, mcp, vscode, ...)
  --since <iso>         Filter entries at or after an ISO timestamp
  --json                Print entries and stats as JSON
  --html                Render a self-contained HTML dashboard
  --out <file>          Write history output to a file (useful with --html)
  --clear               Clear all entries in the history file

With no --text, --input, or positional prompt, review reads stdin:
  promptcraft review <<'PROMPTCRAFT'
  add rate limiting to src/api/login.ts
  PROMPTCRAFT

Install options:
  --global              Install in the current user's home directory
  --dir <path>          Project root (default: current directory)
  --cli <command>       Command written into wrappers (default: ${DEFAULT_CLI})
  --force               Overwrite wrapper files that already exist
  --list                List supported harnesses

Harnesses: ${HARNESSES.join(", ")}

Examples:
  promptcraft review "fix the login thing, it's broken"
  promptcraft review --repo . --record "update src/api/login.ts"
  promptcraft review --rules ./rules.json "add rate limiting"
  promptcraft history --html --out history.html
  promptcraft rules validate ./rules.json
  promptcraft install codex --global
  promptcraft install claude gemini cursor --dir .
  promptcraft install copilot --cli "node /path/to/PromptCraft/packages/cli/dist/cli.js"
`

/** Parse CLI arguments into a command. Exported for tests. */
export function parseArgs(argv: readonly string[]): Command {
  const first = argv[0]

  if (!first) return { name: "help" }
  if (first === "help" || first === "--help" || first === "-h") {
    return { name: "help" }
  }
  if (first === "--version" || first === "-v" || first === "version") {
    return { name: "version" }
  }
  if (first === "install") return parseInstall(argv.slice(1))
  if (first === "print") return parsePrint(argv.slice(1))
  if (first === "history") return parseHistory(argv.slice(1))
  if (first === "rules") return parseRules(argv.slice(1))

  if (first.startsWith("-")) return parseReview(argv)
  if (first === "review") return parseReview(argv.slice(1))
  return parseReview(argv)
}

function parseReview(argv: readonly string[]): Command {
  const command: Extract<Command, { name: "review" }> = {
    name: "review",
    json: false,
    suggest: false,
    summary: false,
    contextFiles: [],
    record: false,
    help: false,
  }
  const positional: string[] = []
  let flags = true

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (flags && arg === "--") {
      flags = false
      continue
    }
    if (!flags || !arg.startsWith("-") || arg === "-") {
      positional.push(arg)
      continue
    }
    switch (arg) {
      case "--json":
        command.json = true
        break
      case "--suggest":
        command.suggest = true
        break
      case "--scaffold":
        command.suggest = true
        break
      case "--summary":
        command.summary = true
        break
      case "--record":
        command.record = true
        break
      case "--help":
      case "-h":
        command.help = true
        break
      case "--text": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--text needs a value")
        command.text = value
        index += 1
        break
      }
      case "--input": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--input needs a path")
        command.input = value
        index += 1
        break
      }
      case "--repo": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--repo needs a directory path")
        command.repo = value
        index += 1
        break
      }
      case "--context": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--context needs a file path")
        command.contextFiles.push(value)
        index += 1
        break
      }
      case "--rules": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--rules needs a JSON rule-pack path")
        command.rules = value
        index += 1
        break
      }
      case "--history": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--history needs a file path")
        command.historyFile = value
        command.record = true
        index += 1
        break
      }
      case "--source": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--source needs a name")
        command.source = value
        index += 1
        break
      }
      case "--max-findings": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--max-findings needs a number")
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new UsageError("--max-findings must be a non-negative integer")
        }
        command.maxFindings = parsed
        index += 1
        break
      }
      case "--weak-threshold": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--weak-threshold needs a number")
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
          throw new UsageError("--weak-threshold must be an integer between 0 and 100")
        }
        command.weakThreshold = parsed
        index += 1
        break
      }
      default:
        throw new UsageError(`unknown option: ${arg}`)
    }
  }

  if (positional.length > 0) command.text = positional.join(" ")
  return command
}

function parseHistory(argv: readonly string[]): Command {
  const command: Extract<Command, { name: "history" }> = {
    name: "history",
    json: false,
    html: false,
    clear: false,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    switch (arg) {
      case "--json":
        command.json = true
        break
      case "--html":
        command.html = true
        break
      case "--clear":
        command.clear = true
        break
      case "--help":
      case "-h":
        command.help = true
        break
      case "--file":
      case "--history": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError(`${arg} needs a file path`)
        command.file = value
        index += 1
        break
      }
      case "--out": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--out needs a file path")
        command.out = value
        index += 1
        break
      }
      case "--source": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--source needs a name")
        command.source = value
        index += 1
        break
      }
      case "--since": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--since needs an ISO timestamp")
        command.since = value
        index += 1
        break
      }
      case "--limit": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--limit needs a number")
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new UsageError("--limit must be a non-negative integer")
        }
        command.limit = parsed
        index += 1
        break
      }
      default:
        throw new UsageError(`unknown option: ${arg}`)
    }
  }

  return command
}

function parseRules(argv: readonly string[]): Command {
  const first = argv[0]
  if (!first || first === "list") return { name: "rules", action: "list", help: false }
  if (first === "--help" || first === "-h") return { name: "rules", action: "list", help: true }
  if (first === "validate") {
    const file = argv[1]
    if (!file) throw new UsageError("rules validate needs a JSON rule-pack file path")
    return { name: "rules", action: "validate", file, help: false }
  }
  throw new UsageError(`unknown rules subcommand: ${first} (expected list or validate)`)
}

function parseInstall(argv: readonly string[]): Command {
  const command: Extract<Command, { name: "install" }> = {
    name: "install",
    harnesses: [],
    list: false,
    global: false,
    force: false,
    cli: process.env.PROMPTCRAFT_CLI?.trim() || DEFAULT_CLI,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    switch (arg) {
      case "--global":
        command.global = true
        break
      case "--project":
        command.global = false
        break
      case "--force":
        command.force = true
        break
      case "--list":
        command.list = true
        break
      case "--help":
      case "-h":
        command.help = true
        break
      case "--dir": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--dir needs a path")
        command.root = value
        index += 1
        break
      }
      case "--cli": {
        const value = argv[index + 1]
        if (value === undefined) throw new UsageError("--cli needs a command")
        command.cli = value
        index += 1
        break
      }
      default:
        if (arg.startsWith("-")) throw new UsageError(`unknown option: ${arg}`)
        if (arg === "all") {
          command.harnesses.push(...HARNESSES)
          continue
        }
        if (!isHarness(arg)) {
          throw new UsageError(`unknown harness: ${arg} (expected ${HARNESSES.join(", ")})`)
        }
        command.harnesses.push(arg)
    }
  }

  if (command.harnesses.length === 0) command.harnesses.push("codex")
  command.harnesses = [...new Set(command.harnesses)]
  return command
}

function parsePrint(argv: readonly string[]): Command {
  const harness = argv[0]
  if (!harness) throw new UsageError(`print needs a harness (${HARNESSES.join(", ")})`)
  if (!isHarness(harness)) throw new UsageError(`unknown harness: ${harness}`)
  let cli = process.env.PROMPTCRAFT_CLI?.trim() || DEFAULT_CLI
  for (let index = 1; index < argv.length; index += 1) {
    if (argv[index] !== "--cli") throw new UsageError(`unknown option: ${argv[index]}`)
    const value = argv[index + 1]
    if (value === undefined) throw new UsageError("--cli needs a command")
    cli = value
    index += 1
  }
  return { name: "print", harness, cli }
}

interface Io {
  stdin: Readable & { isTTY?: boolean }
  stdout: (text: string) => void
  stderr: (text: string) => void
}

const defaultIo: Io = {
  stdin: process.stdin,
  stdout: (text) => process.stdout.write(`${text}\n`),
  stderr: (text) => process.stderr.write(`${text}\n`),
}

async function readStdin(io: Io): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of io.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  }
  return Buffer.concat(chunks).toString("utf8")
}

function serializeAnalysis(analysis: Awaited<ReturnType<typeof analyze>>): string {
  return JSON.stringify(
    {
      prompt: analysis.prompt,
      score: analysis.score,
      grade: analysis.grade,
      findings: analysis.findings,
      strengths: analysis.strengths,
      features: analysis.features,
      improvedPrompt: analysis.improvedPrompt,
      isWeak: analysis.isWeak,
      llm: analysis.llm,
      llmError: analysis.llmError,
    },
    null,
    2,
  )
}

function formatInstall(result: InstallResult): string {
  const lines = [`PromptCraft installed for ${result.harness} in ${result.root}`]
  for (const file of result.files) {
    lines.push(`  ${file.status.padEnd(9)} ${file.path}`)
  }
  const skipped = result.files.filter((file) => file.status === "skipped")
  if (skipped.length > 0) {
    lines.push("", "Some files already existed. Re-run with --force to replace them.")
  }
  lines.push(...nextSteps(result.harness))
  return lines.join("\n")
}

function nextSteps(harness: Harness): string[] {
  switch (harness) {
    case "codex":
      return ["", "Restart Codex, then run `$promptcraft` (or `/skills`) to review a prompt."]
    case "claude":
      return ["", "Restart Claude Code, then run `/prompt-review <prompt>`."]
    case "gemini":
      return ["", "Run `/commands reload` in Gemini CLI, then `/prompt-review <prompt>`."]
    case "cursor":
      return ["", "Reload Cursor, then run `/prompt-review <prompt>` in Agent chat."]
    case "copilot":
      return ["", "In VS Code Chat, run `/prompt-review <prompt>`."]
    case "agy":
      return [
        "",
        "Start a new agy session, then ask it to review a prompt (or invoke `$promptcraft`).",
      ]
  }
}

async function version(): Promise<string> {
  const raw = await readFile(new URL("../package.json", import.meta.url), "utf8")
  const parsed = JSON.parse(raw) as { version?: string }
  return parsed.version ?? "0.0.0"
}

/** Run the CLI. Returns a process exit code. Exported for tests. */
export async function main(argv: readonly string[] = process.argv.slice(2), io: Io = defaultIo): Promise<number> {
  try {
    const command = parseArgs(argv)

    switch (command.name) {
      case "help":
        io.stdout(HELP.trimEnd())
        return 0
      case "version":
        io.stdout(await version())
        return 0
      case "print": {
        const blocks: string[] = []
        const files =
          command.harness === "codex" ? ["SKILL.md", "agents/openai.yaml"] : undefined
        const names = files ?? [templateName(command.harness)]
        for (const file of names) {
          blocks.push(`# ${command.harness}/${file}`, await renderTemplate(command.harness, file, command.cli))
        }
        io.stdout(blocks.join("\n"))
        return 0
      }
      case "install": {
        if (command.help) {
          io.stdout(HELP.trimEnd())
          return 0
        }
        if (command.list) {
          io.stdout(describeHarnesses())
          return 0
        }
        if (command.global && command.root) {
          throw new UsageError("--global and --dir cannot be used together")
        }
        if (command.global && command.harnesses.includes("copilot")) {
          throw new UsageError("copilot prompt files are project-scoped; drop --global")
        }
        const results: InstallResult[] = []
        for (const harness of command.harnesses) {
          results.push(
            await installHarness(harness, {
              root: command.root,
              global: command.global,
              force: command.force,
              cli: command.cli,
            }),
          )
        }
        io.stdout(results.map(formatInstall).join("\n\n"))
        return 0
      }
      case "history": {
        if (command.help) {
          io.stdout(HELP.trimEnd())
          return 0
        }
        const filePath = command.file ?? defaultHistoryPath()
        if (command.clear) {
          await clearHistory(filePath)
          io.stdout(`Cleared history at ${filePath}`)
          return 0
        }
        const entries = await readHistoryEntries({
          filePath,
          limit: command.limit,
          source: command.source,
          since: command.since,
        })
        const stats = computeHistoryStats(entries)
        const output = command.json
          ? JSON.stringify({ file: filePath, stats, entries }, null, 2)
          : command.html
            ? formatHistoryHtml(entries, stats)
            : formatHistoryReport(entries, stats)
        if (command.out) {
          const outPath = resolve(command.out)
          await mkdir(dirname(outPath), { recursive: true })
          await writeFile(outPath, output, "utf8")
          io.stdout(`Wrote history report to ${outPath}`)
        } else {
          io.stdout(output)
        }
        return 0
      }
      case "rules": {
        if (command.help) {
          io.stdout(HELP.trimEnd())
          return 0
        }
        if (command.action === "validate") {
          const pack = await loadRulePackFile(command.file!)
          const compiled = compileRulePack(pack)
          io.stdout(
            `Valid rule pack${pack.name ? ` "${pack.name}"` : ""}: ${pack.rules?.length ?? 0} custom rule(s), ${compiled.length} active rule(s).`,
          )
          return 0
        }
        const lines = defaultRules.map(
          (rule) => `${rule.id.padEnd(24)} ${rule.category.padEnd(13)} w=${String(rule.weight).padEnd(3)} ${rule.title}`,
        )
        io.stdout(lines.join("\n"))
        return 0
      }
      case "review": {
        if (command.help) {
          io.stdout(HELP.trimEnd())
          return 0
        }
        if (command.text !== undefined && command.input !== undefined) {
          throw new UsageError("use either --text or --input, not both")
        }

        let text = command.text
        if (text === undefined && command.input !== undefined) {
          text = await readFile(command.input, "utf8")
        }
        if (text === undefined) {
          if (io.stdin.isTTY) {
            throw new UsageError("no prompt provided (pass a prompt, --input <file>, or pipe stdin)")
          }
          text = await readStdin(io)
        }

        const prompt = text.trim()
        if (!prompt) throw new UsageError("the prompt is empty")

        const configDir = command.repo ? resolve(command.repo) : process.cwd()
        const config = await loadConfig(configDir)
        const rulePack = command.rules
          ? await loadRulePackFile(command.rules)
          : config?.rules
        const rules = rulePack ? compileRulePack(rulePack) : undefined
        const context = await loadRepoContext(prompt, {
          repoRoot: command.repo,
          files: command.contextFiles,
        })
        const weakThreshold = command.weakThreshold ?? config?.weakThreshold
        const maxFindings = command.maxFindings ?? config?.maxFindings

        const analysis = await analyze(prompt, {
          weakThreshold,
          ...(rules ? { rules } : {}),
          ...(context ? { context } : {}),
        })

        const shouldRecord = command.record || Boolean(config?.recordHistory)
        if (shouldRecord) {
          const historyFile = command.historyFile ?? config?.historyFile ?? defaultHistoryPath()
          await appendHistoryEntry(
            createHistoryEntry(analysis, { source: command.source ?? "cli" }),
            historyFile,
          )
        }

        if (command.json) io.stdout(serializeAnalysis(analysis))
        else if (command.summary) io.stdout(formatSummary(analysis))
        else if (command.suggest) {
          io.stdout(analysis.llm?.rewrittenPrompt ?? analysis.improvedPrompt)
        } else {
          io.stdout(
            formatReport(analysis, {
              maxFindings,
              footer:
                analysis.findings.length > 0
                  ? "Send the suggested prompt above instead of your original, or edit it first."
                  : undefined,
            }),
          )
        }
        return 0
      }
    }
    return 0
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`promptcraft: ${error.message}`)
      io.stderr("Run `promptcraft --help` for usage.")
      return 2
    }
    io.stderr(`promptcraft: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

function templateName(harness: Harness): string {
  switch (harness) {
    case "codex":
    case "agy":
      return "SKILL.md"
    case "claude":
    case "cursor":
      return "prompt-review.md"
    case "gemini":
      return "prompt-review.toml"
    case "copilot":
      return "prompt-review.prompt.md"
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isDirectRun()) {
  void main().then((code) => {
    process.exitCode = code
  })
}
