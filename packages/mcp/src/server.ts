#!/usr/bin/env node
import { realpathSync } from "node:fs"
import process from "node:process"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { handleMcpRequest, parseJsonRpcLine, type JsonRpcResponse } from "./index.js"

function writeResponse(response: JsonRpcResponse): void {
  process.stdout.write(`${JSON.stringify(response)}\n`)
}

/** Run the PromptCraft MCP server over stdio using newline-delimited JSON-RPC 2.0. */
export async function startStdioServer(): Promise<void> {
  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  })

  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parsed = parseJsonRpcLine(trimmed)
    if (!("method" in parsed)) {
      writeResponse(parsed)
      continue
    }
    const response = await handleMcpRequest(parsed)
    if (response) writeResponse(response)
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
  void startStdioServer().catch((error: unknown) => {
    process.stderr.write(`promptcraft-mcp: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
