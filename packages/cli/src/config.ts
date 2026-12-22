import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { validateRulePack, type RulePack } from "@promptcraft/core"

export const DEFAULT_CONFIG_FILE = ".promptcraft.json"

export interface PromptCraftConfig {
  rules?: RulePack
  /** Path to a JSON rule-pack file, relative to the config file directory. */
  rulesFile?: string
  weakThreshold?: number
  maxFindings?: number
  historyFile?: string
  recordHistory?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Load and validate a standalone JSON rule-pack file. */
export async function loadRulePackFile(filePath: string): Promise<RulePack> {
  const raw = await readFile(filePath, "utf8")
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`could not parse rule pack ${filePath}: ${message}`)
  }
  return validateRulePack(parsed)
}

/**
 * Look for `.promptcraft.json` in `dir` and return its parsed configuration,
 * or `undefined` if no config file exists.
 */
export async function loadConfig(dir: string): Promise<PromptCraftConfig | undefined> {
  const configPath = resolve(dir, DEFAULT_CONFIG_FILE)
  let raw: string
  try {
    raw = await readFile(configPath, "utf8")
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT") return undefined
    throw error
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`could not parse ${configPath}: ${message}`)
  }
  if (!isRecord(parsed)) {
    throw new Error(`${configPath} must contain a JSON object`)
  }

  const config: PromptCraftConfig = {}
  if (typeof parsed.rulesFile === "string" && parsed.rulesFile.trim()) {
    config.rulesFile = parsed.rulesFile.trim()
    config.rules = await loadRulePackFile(resolve(dir, config.rulesFile))
  } else if (parsed.rules !== undefined) {
    config.rules = validateRulePack(parsed.rules)
  }

  if (typeof parsed.weakThreshold === "number" && Number.isInteger(parsed.weakThreshold)) {
    if (parsed.weakThreshold >= 0 && parsed.weakThreshold <= 100) {
      config.weakThreshold = parsed.weakThreshold
    }
  }
  if (typeof parsed.maxFindings === "number" && Number.isInteger(parsed.maxFindings) && parsed.maxFindings >= 0) {
    config.maxFindings = parsed.maxFindings
  }
  if (typeof parsed.historyFile === "string" && parsed.historyFile.trim()) {
    config.historyFile = parsed.historyFile.trim()
  }
  if (typeof parsed.recordHistory === "boolean") {
    config.recordHistory = parsed.recordHistory
  }

  return config
}
