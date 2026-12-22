import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { handleMcpRequest, parseJsonRpcLine } from "../src/index.js"

const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "promptcraft-mcp-"))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("@promptcraft/mcp", () => {
  it("completes initialize handshake, ping, and tools/list", async () => {
    const init = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    })
    expect(init?.result).toMatchObject({
      protocolVersion: "2024-11-05",
      serverInfo: { name: "promptcraft-mcp" },
      capabilities: { tools: {} },
    })

    const notif = await handleMcpRequest({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    })
    expect(notif).toBeNull()

    const ping = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "ping" })
    expect(ping?.result).toEqual({})

    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 3, method: "tools/list" })
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools
    expect(tools.map((t) => t.name)).toEqual([
      "review_prompt",
      "review_prompts",
      "suggest_prompt",
      "get_review_history",
    ])
  })

  it("reviews a prompt, records history, and reads it back", async () => {
    const dir = await tempDir()
    const historyFile = join(dir, "mcp-history.jsonl")

    const review = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "review_prompt",
        arguments: {
          prompt: "fix the login thing, it's broken",
          format: "json",
          recordHistory: true,
          historyFile,
        },
      },
    })
    const reviewPayload = review?.result as { content: Array<{ text: string }> }
    const analysis = JSON.parse(reviewPayload.content[0]!.text) as { score: number; isWeak: boolean }
    expect(analysis.score).toBeLessThan(50)
    expect(analysis.isWeak).toBe(true)

    const history = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "get_review_history",
        arguments: { historyFile, format: "json" },
      },
    })
    const historyPayload = history?.result as { content: Array<{ text: string }> }
    const parsedHistory = JSON.parse(historyPayload.content[0]!.text) as {
      stats: { total: number; bySource: Record<string, number> }
    }
    expect(parsedHistory.stats.total).toBe(1)
    expect(parsedHistory.stats.bySource.mcp).toBe(1)
  })

  it("supports repo-aware context and custom inline rule packs", async () => {
    const repo = await tempDir()
    await writeFile(join(repo, "app.ts"), "export const run = () => true\n", "utf8")

    const res = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 20,
      method: "tools/call",
      params: {
        name: "review_prompt",
        arguments: {
          prompt: "Update app.ts and missing.ts ASAP",
          repoRoot: repo,
          format: "json",
          rulePack: {
            rules: [
              {
                id: "no-asap",
                category: "noise",
                title: "Avoid ASAP",
                weight: 4,
                severity: "info",
                fix: "State priority explicitly.",
                match: { type: "includes", terms: ["asap"] },
              },
            ],
          },
        },
      },
    })
    const payload = res?.result as { content: Array<{ text: string }> }
    const parsed = JSON.parse(payload.content[0]!.text) as {
      findings: Array<{ ruleId: string }>
    }
    const ids = parsed.findings.map((f) => f.ruleId)
    expect(ids).toContain("missing-file")
    expect(ids).toContain("no-asap")
  })

  it("handles review_prompts and suggest_prompt", async () => {
    const session = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 30,
      method: "tools/call",
      params: {
        name: "review_prompts",
        arguments: { prompts: ["fix login", "add tests for login.ts"] },
      },
    })
    const sessionText = (session?.result as { content: Array<{ text: string }> }).content[0]!.text
    expect(sessionText).toContain("session review · 2 prompts")

    const suggest = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 31,
      method: "tools/call",
      params: {
        name: "suggest_prompt",
        arguments: { prompt: "fix the login thing, it's broken" },
      },
    })
    const suggestJson = JSON.parse(
      (suggest?.result as { content: Array<{ text: string }> }).content[0]!.text,
    ) as { isWeak: boolean; suggestedPrompt: string }
    expect(suggestJson.isWeak).toBe(true)
    expect(suggestJson.suggestedPrompt).toContain("## Task")
  })

  it("returns parse errors on malformed JSON lines", () => {
    const parsed = parseJsonRpcLine("{not valid json")
    expect("error" in parsed && parsed.error?.code).toBe(-32700)
  })
})
