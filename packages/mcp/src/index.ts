import {
  appendHistoryEntry,
  defaultHistoryPath,
  loadConfig,
  loadRepoContext,
  readHistoryEntries,
} from "@promptcraft/cli"
import {
  analyze,
  compileRulePack,
  computeHistoryStats,
  createHistoryEntry,
  formatHistoryReport,
  formatReport,
  formatSessionReport,
  formatSummary,
  suggestedPromptFor,
  validateRulePack,
  type Analysis,
} from "@promptcraft/core"

export const MCP_PROTOCOL_VERSION = "2024-11-05"
export const MCP_SERVER_INFO = {
  name: "promptcraft-mcp",
  version: "0.1.0",
} as const

export interface JsonRpcRequest {
  jsonrpc: "2.0"
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: "2.0"
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "review_prompt",
    description:
      "Review a coding-agent prompt before sending it. Returns score, grade, actionable findings, and a ready-to-apply suggested prompt. Do not execute the task inside the prompt during review.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["prompt"],
      properties: {
        prompt: {
          type: "string",
          description: "The prompt text to review, exactly as written.",
        },
        format: {
          type: "string",
          enum: ["markdown", "json", "summary", "suggest"],
          default: "markdown",
          description: "Output shape for the review.",
        },
        repoRoot: {
          type: "string",
          description: "Optional repository root used to verify referenced file paths and load .promptcraft.json.",
        },
        files: {
          type: "array",
          items: { type: "string" },
          description: "Optional file paths to attach for repo-aware context.",
        },
        maxFindings: {
          type: "integer",
          minimum: 0,
          description: "Maximum findings to show in Markdown output (default 8).",
        },
        weakThreshold: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description: "Score below which the prompt is flagged as weak (default 85).",
        },
        rulePack: {
          type: "object",
          description: "Optional inline JSON rule pack extending or replacing built-in rules.",
        },
        recordHistory: {
          type: "boolean",
          description: "When true, append this review to cross-session history.",
        },
        historyFile: {
          type: "string",
          description: "Optional custom JSONL history file path.",
        },
        source: {
          type: "string",
          description: "Optional source tag for history (default: mcp).",
        },
      },
    },
  },
  {
    name: "review_prompts",
    description:
      "Review multiple prompts (for example, all user prompts in a session) and return a session report with the average score and weakest prompt rewrite.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["prompts"],
      properties: {
        prompts: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Prompts to analyze in order.",
        },
        format: {
          type: "string",
          enum: ["markdown", "json"],
          default: "markdown",
        },
        repoRoot: { type: "string" },
        maxFindings: { type: "integer", minimum: 0 },
        weakThreshold: { type: "integer", minimum: 0, maximum: 100 },
        rulePack: { type: "object" },
      },
    },
  },
  {
    name: "suggest_prompt",
    description:
      "Return the ready-to-apply improved prompt alongside score, grade, and isWeak flag.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        repoRoot: { type: "string" },
        files: { type: "array", items: { type: "string" } },
        weakThreshold: { type: "integer", minimum: 0, maximum: 100 },
        rulePack: { type: "object" },
      },
    },
  },
  {
    name: "get_review_history",
    description:
      "Retrieve cross-session PromptCraft review history entries and aggregate statistics (average score, trend, recurring issues).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        limit: { type: "integer", minimum: 0 },
        source: { type: "string" },
        since: { type: "string" },
        historyFile: { type: "string" },
        format: { type: "string", enum: ["markdown", "json"], default: "markdown" },
      },
    },
  },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((item): item is string => typeof item === "string")
}

function asInt(value: unknown, min: number, max?: number): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined
  if (value < min) return undefined
  if (max !== undefined && value > max) return undefined
  return value
}

function textResult(text: string, isError = false) {
  return {
    content: [{ type: "text", text }],
    ...(isError ? { isError: true } : {}),
  }
}

async function resolveAnalyzeInputs(args: Record<string, unknown>) {
  const repoRoot = asString(args.repoRoot)
  const files = asStringArray(args.files)
  const config = repoRoot ? await loadConfig(repoRoot) : undefined
  const rulePack = args.rulePack !== undefined ? validateRulePack(args.rulePack) : config?.rules
  const rules = rulePack ? compileRulePack(rulePack) : undefined
  const weakThreshold = asInt(args.weakThreshold, 0, 100) ?? config?.weakThreshold
  const maxFindings = asInt(args.maxFindings, 0) ?? config?.maxFindings
  return { repoRoot, files, config, rules, weakThreshold, maxFindings }
}

async function callReviewPrompt(args: Record<string, unknown>) {
  const prompt = asString(args.prompt)?.trim()
  if (!prompt) throw new Error("`prompt` must be a non-empty string")

  const format = asString(args.format) ?? "markdown"
  const { repoRoot, files, config, rules, weakThreshold, maxFindings } =
    await resolveAnalyzeInputs(args)
  const context = await loadRepoContext(prompt, { repoRoot, files })

  const analysis = await analyze(prompt, {
    ...(weakThreshold !== undefined ? { weakThreshold } : {}),
    ...(rules ? { rules } : {}),
    ...(context ? { context } : {}),
  })

  const shouldRecord = args.recordHistory === true || Boolean(config?.recordHistory)
  if (shouldRecord) {
    const historyFile =
      asString(args.historyFile) ?? config?.historyFile ?? defaultHistoryPath()
    await appendHistoryEntry(
      createHistoryEntry(analysis, { source: asString(args.source) ?? "mcp" }),
      historyFile,
    )
  }

  switch (format) {
    case "json":
      return textResult(JSON.stringify(analysis, null, 2))
    case "summary":
      return textResult(formatSummary(analysis))
    case "suggest":
      return textResult(suggestedPromptFor(analysis))
    default:
      return textResult(
        formatReport(analysis, {
          maxFindings,
          footer:
            analysis.findings.length > 0
              ? "Send the suggested prompt above instead of your original, or edit it first."
              : undefined,
        }),
      )
  }
}

async function callReviewPrompts(args: Record<string, unknown>) {
  const prompts = asStringArray(args.prompts)?.map((p) => p.trim()).filter(Boolean)
  if (!prompts || prompts.length === 0) {
    throw new Error("`prompts` must be a non-empty array of strings")
  }

  const format = asString(args.format) ?? "markdown"
  const { repoRoot, rules, weakThreshold, maxFindings } = await resolveAnalyzeInputs(args)

  const analyses: Analysis[] = []
  for (const prompt of prompts) {
    const context = repoRoot ? await loadRepoContext(prompt, { repoRoot }) : undefined
    analyses.push(
      await analyze(prompt, {
        ...(weakThreshold !== undefined ? { weakThreshold } : {}),
        ...(rules ? { rules } : {}),
        ...(context ? { context } : {}),
      }),
    )
  }

  const averageScore = Math.round(
    analyses.reduce((sum, item) => sum + item.score, 0) / analyses.length,
  )
  const worst = analyses.reduce(
    (best, item) => (item.score < best.score ? item : best),
    analyses[0]!,
  )

  if (format === "json") {
    return textResult(
      JSON.stringify(
        {
          averageScore,
          weakestSuggestedPrompt: suggestedPromptFor(worst),
          entries: prompts.map((prompt, index) => ({ prompt, analysis: analyses[index]! })),
        },
        null,
        2,
      ),
    )
  }

  return textResult(
    formatSessionReport(
      {
        entries: prompts.map((prompt, index) => ({ prompt, analysis: analyses[index]! })),
        averageScore,
      },
      { maxFindings },
    ),
  )
}

async function callSuggestPrompt(args: Record<string, unknown>) {
  const prompt = asString(args.prompt)?.trim()
  if (!prompt) throw new Error("`prompt` must be a non-empty string")
  const { repoRoot, files, rules, weakThreshold } = await resolveAnalyzeInputs(args)
  const context = await loadRepoContext(prompt, { repoRoot, files })
  const analysis = await analyze(prompt, {
    ...(weakThreshold !== undefined ? { weakThreshold } : {}),
    ...(rules ? { rules } : {}),
    ...(context ? { context } : {}),
  })
  return textResult(
    JSON.stringify(
      {
        score: analysis.score,
        grade: analysis.grade,
        isWeak: analysis.isWeak,
        suggestedPrompt: suggestedPromptFor(analysis),
      },
      null,
      2,
    ),
  )
}

async function callGetHistory(args: Record<string, unknown>) {
  const filePath = asString(args.historyFile) ?? defaultHistoryPath()
  const entries = await readHistoryEntries({
    filePath,
    limit: asInt(args.limit, 0),
    source: asString(args.source),
    since: asString(args.since),
  })
  const stats = computeHistoryStats(entries)
  if (asString(args.format) === "json") {
    return textResult(JSON.stringify({ file: filePath, stats, entries }, null, 2))
  }
  return textResult(formatHistoryReport(entries, stats))
}

/** Handle a single JSON-RPC 2.0 MCP request. Returns `null` for notifications. */
export async function handleMcpRequest(
  request: JsonRpcRequest,
): Promise<JsonRpcResponse | null> {
  const isNotification = request.id === undefined
  const id = request.id ?? null

  try {
    switch (request.method) {
      case "initialize": {
        const requested = asString(request.params?.protocolVersion)
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: requested || MCP_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: MCP_SERVER_INFO,
          },
        }
      }
      case "notifications/initialized":
      case "notifications/cancelled":
        return isNotification ? null : { jsonrpc: "2.0", id, result: {} }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} }
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } }
      case "tools/call": {
        const params = request.params
        const name = asString(params?.name)
        const args = isRecord(params?.arguments) ? params.arguments : {}
        if (!name) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: "tools/call requires a tool name" },
          }
        }
        try {
          if (name === "review_prompt") {
            return { jsonrpc: "2.0", id, result: await callReviewPrompt(args) }
          }
          if (name === "review_prompts") {
            return { jsonrpc: "2.0", id, result: await callReviewPrompts(args) }
          }
          if (name === "suggest_prompt") {
            return { jsonrpc: "2.0", id, result: await callSuggestPrompt(args) }
          }
          if (name === "get_review_history") {
            return { jsonrpc: "2.0", id, result: await callGetHistory(args) }
          }
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `unknown tool: ${name}` },
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return { jsonrpc: "2.0", id, result: textResult(`Error: ${message}`, true) }
        }
      }
      default:
        if (isNotification) return null
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `method not found: ${request.method}` },
        }
    }
  } catch (error) {
    if (isNotification) return null
    const message = error instanceof Error ? error.message : String(error)
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message },
    }
  }
}

/** Parse one line of JSON-RPC input safely. */
export function parseJsonRpcLine(line: string): JsonRpcRequest | JsonRpcResponse {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    }
  }
  if (!isRecord(parsed) || parsed.jsonrpc !== "2.0" || typeof parsed.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: isRecord(parsed) && (typeof parsed.id === "string" || typeof parsed.id === "number") ? parsed.id : null,
      error: { code: -32600, message: "Invalid Request" },
    }
  }
  return {
    jsonrpc: "2.0",
    ...(parsed.id !== undefined ? { id: parsed.id as string | number | null } : {}),
    method: parsed.method,
    ...(isRecord(parsed.params) ? { params: parsed.params } : {}),
  }
}
