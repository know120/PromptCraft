import { excerpt, hasType, isCodeTask } from "./rules/helpers.js"
import { defaultRules } from "./rules/index.js"
import type {
  Category,
  PromptFeatures,
  Rule,
  RuleDetection,
  Severity,
  TaskType,
} from "./types.js"

const VALID_CATEGORIES = new Set<Category>([
  "clarity",
  "context",
  "scope",
  "verification",
  "output",
  "noise",
])

const VALID_SEVERITIES = new Set<Severity>(["error", "warn", "info"])

const VALID_TASK_TYPES = new Set<TaskType>([
  "bug",
  "feature",
  "refactor",
  "test",
  "docs",
  "review",
  "performance",
  "setup",
  "question",
  "unknown",
])

const RULE_ID_RE = /^[a-z0-9][a-z0-9._-]*$/i

export type JsonRuleMatch =
  | {
      type: "regex"
      pattern: string
      flags?: string
      /** `forbid` flags when matched (default); `require` flags when absent. */
      mode?: "forbid" | "require"
    }
  | {
      type: "includes"
      terms: readonly string[]
      mode?: "forbid" | "require"
      caseSensitive?: boolean
    }
  | {
      type: "maxWords"
      value: number
    }
  | {
      type: "minWords"
      value: number
    }

export interface JsonRuleApplies {
  taskTypes?: readonly TaskType[]
  codeTaskOnly?: boolean
  substantiveOnly?: boolean
  /** Optional regex pattern that must match the prompt for the rule to apply. */
  whenMatches?: string
}

export interface JsonRuleDefinition {
  id: string
  category: Category
  title: string
  description?: string
  weight: number
  severity: Severity
  strength?: string
  detail?: string
  fix: string
  appliesTo?: JsonRuleApplies
  match: JsonRuleMatch
}

export interface RulePack {
  name?: string
  version?: string
  /** Inherit built-in rules (`default`) or start empty (`none`). */
  extends?: "default" | "none"
  /** Built-in rule IDs to disable when extending defaults. */
  disable?: readonly string[]
  /** Custom JSON rules to append (or replace by matching `id`). */
  rules?: readonly JsonRuleDefinition[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string`)
  }
  return value.trim()
}

function compileRegex(pattern: string, flags: string | undefined, label: string): RegExp {
  if (!pattern) throw new Error(`${label} pattern must not be empty`)
  const safeFlags = (flags ?? "i").replace(/g/g, "")
  try {
    return new RegExp(pattern, safeFlags)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`${label} invalid regex: ${message}`)
  }
}

function validateMatch(raw: unknown, label: string): JsonRuleMatch {
  if (!isRecord(raw)) throw new Error(`${label}.match must be an object`)
  const type = raw.type

  if (type === "regex") {
    const pattern = assertNonEmptyString(raw.pattern, `${label}.match.pattern`)
    const flags = raw.flags === undefined ? undefined : String(raw.flags)
    compileRegex(pattern, flags, `${label}.match`)
    const mode = raw.mode === undefined ? "forbid" : raw.mode
    if (mode !== "forbid" && mode !== "require") {
      throw new Error(`${label}.match.mode must be "forbid" or "require"`)
    }
    return { type: "regex", pattern, ...(flags !== undefined ? { flags } : {}), mode }
  }

  if (type === "includes") {
    if (!Array.isArray(raw.terms) || raw.terms.length === 0) {
      throw new Error(`${label}.match.terms must be a non-empty array of strings`)
    }
    const terms = raw.terms.map((term, index) =>
      assertNonEmptyString(term, `${label}.match.terms[${index}]`),
    )
    const mode = raw.mode === undefined ? "forbid" : raw.mode
    if (mode !== "forbid" && mode !== "require") {
      throw new Error(`${label}.match.mode must be "forbid" or "require"`)
    }
    const caseSensitive = raw.caseSensitive === true
    return { type: "includes", terms, mode, caseSensitive }
  }

  if (type === "maxWords" || type === "minWords") {
    const value = raw.value
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`${label}.match.value must be a non-negative number`)
    }
    return { type, value }
  }

  throw new Error(`${label}.match.type must be "regex", "includes", "maxWords", or "minWords"`)
}

function validateApplies(raw: unknown, label: string): JsonRuleApplies | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) throw new Error(`${label}.appliesTo must be an object`)

  const result: JsonRuleApplies = {}
  if (raw.taskTypes !== undefined) {
    if (!Array.isArray(raw.taskTypes)) {
      throw new Error(`${label}.appliesTo.taskTypes must be an array`)
    }
    for (const taskType of raw.taskTypes) {
      if (typeof taskType !== "string" || !VALID_TASK_TYPES.has(taskType as TaskType)) {
        throw new Error(`${label}.appliesTo.taskTypes contains unknown task type: ${String(taskType)}`)
      }
    }
    result.taskTypes = [...(raw.taskTypes as TaskType[])]
  }
  if (raw.codeTaskOnly !== undefined) {
    if (typeof raw.codeTaskOnly !== "boolean") {
      throw new Error(`${label}.appliesTo.codeTaskOnly must be a boolean`)
    }
    result.codeTaskOnly = raw.codeTaskOnly
  }
  if (raw.substantiveOnly !== undefined) {
    if (typeof raw.substantiveOnly !== "boolean") {
      throw new Error(`${label}.appliesTo.substantiveOnly must be a boolean`)
    }
    result.substantiveOnly = raw.substantiveOnly
  }
  if (raw.whenMatches !== undefined) {
    const pattern = assertNonEmptyString(raw.whenMatches, `${label}.appliesTo.whenMatches`)
    compileRegex(pattern, "i", `${label}.appliesTo.whenMatches`)
    result.whenMatches = pattern
  }
  return result
}

/** Validate untrusted JSON as a PromptCraft rule pack. */
export function validateRulePack(raw: unknown): RulePack {
  if (!isRecord(raw)) {
    throw new Error("rule pack must be a JSON object")
  }

  const pack: RulePack = {}
  if (raw.name !== undefined) pack.name = assertNonEmptyString(raw.name, "rulePack.name")
  if (raw.version !== undefined) pack.version = assertNonEmptyString(raw.version, "rulePack.version")

  if (raw.extends !== undefined) {
    if (raw.extends !== "default" && raw.extends !== "none") {
      throw new Error('rulePack.extends must be "default" or "none"')
    }
    pack.extends = raw.extends
  }

  if (raw.disable !== undefined) {
    if (!Array.isArray(raw.disable)) {
      throw new Error("rulePack.disable must be an array of rule IDs")
    }
    pack.disable = raw.disable.map((id, index) =>
      assertNonEmptyString(id, `rulePack.disable[${index}]`),
    )
  }

  if (raw.rules !== undefined) {
    if (!Array.isArray(raw.rules)) {
      throw new Error("rulePack.rules must be an array")
    }
    const rules: JsonRuleDefinition[] = []
    for (let index = 0; index < raw.rules.length; index += 1) {
      const entry = raw.rules[index]
      const label = `rulePack.rules[${index}]`
      if (!isRecord(entry)) throw new Error(`${label} must be an object`)

      const id = assertNonEmptyString(entry.id, `${label}.id`)
      if (!RULE_ID_RE.test(id)) {
        throw new Error(`${label}.id must contain only letters, numbers, ".", "_", or "-"`)
      }
      const category = entry.category
      if (typeof category !== "string" || !VALID_CATEGORIES.has(category as Category)) {
        throw new Error(`${label}.category is invalid: ${String(category)}`)
      }
      const severity = entry.severity
      if (typeof severity !== "string" || !VALID_SEVERITIES.has(severity as Severity)) {
        throw new Error(`${label}.severity must be "error", "warn", or "info"`)
      }
      const weight = entry.weight
      if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
        throw new Error(`${label}.weight must be a number between 1 and 100`)
      }

      rules.push({
        id,
        category: category as Category,
        title: assertNonEmptyString(entry.title, `${label}.title`),
        ...(entry.description !== undefined
          ? { description: assertNonEmptyString(entry.description, `${label}.description`) }
          : {}),
        weight,
        severity: severity as Severity,
        ...(entry.strength !== undefined
          ? { strength: assertNonEmptyString(entry.strength, `${label}.strength`) }
          : {}),
        ...(entry.detail !== undefined
          ? { detail: assertNonEmptyString(entry.detail, `${label}.detail`) }
          : {}),
        fix: assertNonEmptyString(entry.fix, `${label}.fix`),
        ...(entry.appliesTo !== undefined
          ? { appliesTo: validateApplies(entry.appliesTo, label) }
          : {}),
        match: validateMatch(entry.match, label),
      })
    }
    pack.rules = rules
  }

  return pack
}

function compileRule(def: JsonRuleDefinition): Rule {
  const appliesRegex = def.appliesTo?.whenMatches
    ? compileRegex(def.appliesTo.whenMatches, "i", `rule "${def.id}" appliesTo.whenMatches`)
    : undefined

  const regex =
    def.match.type === "regex"
      ? compileRegex(def.match.pattern, def.match.flags, `rule "${def.id}"`)
      : undefined

  const applies = def.appliesTo
    ? (features: PromptFeatures): boolean => {
        if (def.appliesTo?.substantiveOnly && !features.isSubstantive) return false
        if (def.appliesTo?.codeTaskOnly && !isCodeTask(features)) return false
        if (def.appliesTo?.taskTypes?.length && !hasType(features, ...def.appliesTo.taskTypes)) {
          return false
        }
        if (appliesRegex && !appliesRegex.test(features.trimmed)) return false
        return true
      }
    : undefined

  const detect = (features: PromptFeatures): RuleDetection | null => {
    const match = def.match
    if (match.type === "regex" && regex) {
      const hit = features.trimmed.match(regex)
      const mode = match.mode ?? "forbid"
      if (mode === "forbid" && hit) {
        return {
          detail: def.detail ?? `The prompt matched forbidden pattern /${match.pattern}/.`,
          fix: def.fix,
          evidence: excerpt(hit[0]),
        }
      }
      if (mode === "require" && !hit) {
        return {
          detail: def.detail ?? `The prompt is missing required pattern /${match.pattern}/.`,
          fix: def.fix,
          evidence: excerpt(features.trimmed),
        }
      }
      return null
    }

    if (match.type === "includes") {
      const haystack = match.caseSensitive ? features.trimmed : features.trimmed.toLowerCase()
      const matched = match.terms.filter((term) =>
        haystack.includes(match.caseSensitive ? term : term.toLowerCase()),
      )
      const mode = match.mode ?? "forbid"
      if (mode === "forbid" && matched.length > 0) {
        return {
          detail: def.detail ?? `The prompt includes disallowed terms: ${matched.map((t) => `\`${t}\``).join(", ")}.`,
          fix: def.fix,
          evidence: excerpt(matched.join(", ")),
        }
      }
      if (mode === "require" && matched.length === 0) {
        return {
          detail: def.detail ?? `The prompt should include one of: ${match.terms.map((t) => `\`${t}\``).join(", ")}.`,
          fix: def.fix,
          evidence: excerpt(features.trimmed),
        }
      }
      return null
    }

    if (match.type === "maxWords") {
      if (features.wordCount <= match.value) return null
      return {
        detail: def.detail ?? `The prompt is ${features.wordCount} words (maximum ${match.value}).`,
        fix: def.fix,
        evidence: excerpt(features.trimmed),
      }
    }

    if (match.type === "minWords") {
      if (features.wordCount >= match.value) return null
      return {
        detail: def.detail ?? `The prompt is ${features.wordCount} words (minimum ${match.value}).`,
        fix: def.fix,
        evidence: excerpt(features.trimmed),
      }
    }

    return null
  }

  return {
    id: def.id,
    category: def.category,
    title: def.title,
    description: def.description ?? def.title,
    weight: def.weight,
    severity: def.severity,
    ...(def.strength ? { strength: def.strength } : {}),
    ...(applies ? { applies } : {}),
    detect,
  }
}

/** Compile a validated rule pack into executable `Rule` objects. */
export function compileRulePack(
  pack: RulePack,
  baseRules: readonly Rule[] = defaultRules,
): Rule[] {
  const disabled = new Set(pack.disable ?? [])
  const starting =
    pack.extends === "none" ? [] : baseRules.filter((rule) => !disabled.has(rule.id))

  const byId = new Map<string, Rule>()
  for (const rule of starting) byId.set(rule.id, rule)
  for (const def of pack.rules ?? []) {
    if (disabled.has(def.id)) continue
    byId.set(def.id, compileRule(def))
  }
  return [...byId.values()]
}

/** Validate and compile an optional untrusted rule pack, falling back to base rules. */
export function resolveRules(
  pack: unknown,
  baseRules: readonly Rule[] = defaultRules,
): readonly Rule[] {
  if (pack === undefined || pack === null) return baseRules
  return compileRulePack(validateRulePack(pack), baseRules)
}
