/**
 * @promptcraft/core
 *
 * A dependency-free prompt review engine. Adapters (OpenCode, Codex, CLI,
 * HTTP) call `analyze()` and decide how to present the result.
 */

export {
  DEFAULT_WEAK_THRESHOLD,
  analyze,
  analyzePrompt,
  analyzePrompts,
  gradeFor,
  isWeakPrompt,
  suggestedPromptFor,
} from "./analyze.js"
export { extractFeatures } from "./features.js"
export {
  computeHistoryStats,
  createHistoryEntry,
  formatHistoryHtml,
  formatHistoryReport,
} from "./history.js"
export { parseLlmReview, reviewPrompt } from "./llm.js"
export { formatReport, formatSessionReport, formatSummary } from "./report.js"
export { buildImprovedPrompt, describeTasks, normalizeAsk } from "./rewrite.js"
export {
  compileRulePack,
  resolveRules,
  validateRulePack,
} from "./rule-pack.js"
export { defaultRules } from "./rules/index.js"
export { defaultRules as rules } from "./rules/index.js"
export * from "./rules/index.js"

export type {
  HistoryEntry,
  HistoryIssueStat,
  HistoryStats,
} from "./history.js"
export type {
  JsonRuleApplies,
  JsonRuleDefinition,
  JsonRuleMatch,
  RulePack,
} from "./rule-pack.js"
export type {
  Analysis,
  AnalyzeOptions,
  Category,
  ContextFile,
  Finding,
  Grade,
  LlmIssue,
  LlmProvider,
  LlmReview,
  PromptContext,
  PromptFeatures,
  Rule,
  RuleDetection,
  Severity,
  TaskType,
} from "./types.js"
