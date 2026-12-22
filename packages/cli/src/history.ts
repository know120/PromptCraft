import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { HistoryEntry } from "@promptcraft/core"

export function defaultHistoryPath(): string {
  const fromEnv = process.env.PROMPTCRAFT_HISTORY?.trim()
  if (fromEnv) return fromEnv
  return join(homedir(), ".promptcraft", "history.jsonl")
}

export async function appendHistoryEntry(
  entry: HistoryEntry,
  filePath: string = defaultHistoryPath(),
): Promise<string> {
  await mkdir(dirname(filePath), { recursive: true })
  await appendFile(filePath, `${JSON.stringify(entry)}\n`, "utf8")
  return filePath
}

export interface ReadHistoryOptions {
  filePath?: string
  limit?: number
  source?: string
  since?: string
}

export async function readHistoryEntries(
  options: ReadHistoryOptions = {},
): Promise<HistoryEntry[]> {
  const filePath = options.filePath ?? defaultHistoryPath()
  let raw: string
  try {
    raw = await readFile(filePath, "utf8")
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT") return []
    throw error
  }

  const entries: HistoryEntry[] = []
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as Partial<HistoryEntry>
      if (
        typeof parsed.id === "string" &&
        typeof parsed.timestamp === "string" &&
        typeof parsed.score === "number" &&
        typeof parsed.grade === "string" &&
        typeof parsed.prompt === "string"
      ) {
        entries.push({
          id: parsed.id,
          timestamp: parsed.timestamp,
          score: parsed.score,
          grade: parsed.grade,
          prompt: parsed.prompt,
          ...(typeof parsed.source === "string" ? { source: parsed.source } : {}),
          ...(typeof parsed.topRuleId === "string" ? { topRuleId: parsed.topRuleId } : {}),
          ...(typeof parsed.topIssue === "string" ? { topIssue: parsed.topIssue } : {}),
          ruleIds: Array.isArray(parsed.ruleIds) ? parsed.ruleIds.filter((r): r is string => typeof r === "string") : [],
          ...(parsed.issueTitles && typeof parsed.issueTitles === "object"
            ? { issueTitles: parsed.issueTitles }
            : {}),
          taskTypes: Array.isArray(parsed.taskTypes) ? parsed.taskTypes : [],
          isWeak: Boolean(parsed.isWeak),
        })
      }
    } catch {
      // Skip corrupted lines rather than breaking the whole history view.
    }
  }

  let filtered = entries
  if (options.source) {
    filtered = filtered.filter((entry) => entry.source === options.source)
  }
  if (options.since) {
    filtered = filtered.filter((entry) => entry.timestamp >= options.since!)
  }

  filtered.sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  if (options.limit !== undefined && options.limit >= 0) {
    return filtered.slice(-options.limit)
  }
  return filtered
}

export async function clearHistory(
  filePath: string = defaultHistoryPath(),
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, "", "utf8")
}
