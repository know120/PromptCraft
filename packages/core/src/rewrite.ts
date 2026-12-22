import type { Analysis, Finding, Grade, PromptFeatures } from "./types.js"

const TASK_NOUNS: Partial<Record<string, string>> = {
  bug: "bug fix",
  feature: "feature",
  refactor: "refactor",
  test: "test change",
  docs: "documentation",
  review: "review",
  performance: "performance work",
  setup: "setup change",
  question: "question",
  unknown: "request",
}

export function describeTasks(features: PromptFeatures): string {
  const names = features.taskTypes
    .filter((type) => type !== "unknown")
    .map((type) => TASK_NOUNS[type] ?? type)
  if (names.length === 0) return "request"
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/**
 * Strip pleasantries and vague hedges from the opening of the request, then
 * tidy whitespace. Deliberately conservative: only well-known filler patterns
 * are removed so the meaning of the prompt is preserved.
 */
export function normalizeAsk(prompt: string): string {
  let text = prompt.trim()
  text = text.replace(/^(?:please|kindly|hey|hi|hello)[\s,]+/i, "")
  text = text.replace(/^(?:can|could|would|will)\s+you\s+(?:please\s+)?/i, "")
  text = text.replace(/^i\s+(?:want|need|would\s+like)\s+you\s+to\s+/i, "")
  text = text.replace(/[\s,;.!]*(?:thanks|thank you|please)[.!]*\s*$/i, "")
  text = text.replace(/\b(?:maybe|perhaps|probably|if possible|kind of|sort of)\s+/gi, "")
  text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
  text = text.replace(/[\s,;:]+$/, "").trim()
  if (/^[a-z]/.test(text)) text = text[0]!.toUpperCase() + text.slice(1)
  return text
}

const has = (findings: readonly Finding[], ruleId: string): boolean =>
  findings.some((finding) => finding.ruleId === ruleId)

/**
 * Build a directly sendable suggested prompt from the original request plus
 * the sections the review found missing. Unknown details become explicit
 * instructions to find or state them, so the result can be sent as-is instead
 * of leaving the user to fill in placeholders.
 */
export function buildImprovedPrompt(
  features: PromptFeatures,
  findings: readonly Finding[],
): string {
  const ask = normalizeAsk(features.trimmed)
  const isBug = features.taskTypes.includes("bug")
  const isSetup = features.taskTypes.includes("setup")
  const isCodeChange = features.taskTypes.some((type) =>
    ["bug", "feature", "refactor", "performance", "setup", "test"].includes(type),
  )
  const wantsProse = features.taskTypes.some((type) =>
    ["review", "docs", "question"].includes(type),
  )

  const sections: string[] = []
  sections.push(`## Task\n${ask || "Describe the change you want."}`)

  const context: string[] = []
  if (!features.hasFilePath && !features.hasAttachedContext && isCodeChange) {
    context.push(
      "- Relevant files: locate the files this change touches and list them before editing.",
    )
  }
  if (features.attachedFilePaths.length > 0 && !features.hasFilePath) {
    context.push(
      `- Attached files: ${features.attachedFilePaths.map((p) => `\`${p}\``).join(", ")}.`,
    )
  }
  if (features.missingFilePaths.length > 0) {
    context.push(
      `- Verify missing paths: ${features.missingFilePaths.map((p) => `\`${p}\``).join(", ")} were not found; locate the real path or confirm whether to create them.`,
    )
  }
  if (!features.hasCurrentVsExpected && (isBug || features.taskTypes.includes("refactor"))) {
    context.push(
      "- Current behaviour: reproduce it and state what happens now.",
      "- Expected behaviour: state the outcome the change must produce.",
    )
  }
  if (isBug && !features.hasErrorOutput) {
    context.push(
      "- Error output: run the failing path and capture the exact error and stack trace.",
    )
  }
  if (!features.hasEnvironment && (isBug || isSetup)) {
    context.push(
      "- Environment: record the runtime, version, and operating system where this occurs.",
    )
  }
  if (context.length > 0) sections.push(`## Context\n${context.join("\n")}`)

  if (isBug && !features.hasSteps) {
    sections.push(
      "## Before you change code\n1. Reproduce the failure and capture the exact error.\n2. Confirm what fails before editing.",
    )
  }

  const done: string[] = []
  if (!features.hasAcceptanceCriteria) {
    done.push(
      wantsProse
        ? "- [ ] The answer addresses the question above."
        : "- [ ] The described behaviour works end to end.",
    )
  }
  if (!features.hasVerification && isCodeChange) {
    done.push("- [ ] The existing tests and build checks pass.")
  }
  if (done.length > 0) sections.push(`## Done when\n${done.join("\n")}`)

  if (!features.hasConstraints && isCodeChange && has(findings, "no-constraints")) {
    sections.push(
      "## Constraints\n- Do not change unrelated behaviour.\n- Do not add dependencies unless the change requires one.",
    )
  }

  if (wantsProse && !features.hasOutputFormat) {
    sections.push(
      "## Answer with\n- A direct answer first, then the supporting detail.\n- The files, functions, or lines the answer relies on.",
    )
  }

  if (has(findings, "multi-task")) {
    sections.push(
      "## Scope\n- Complete only the tasks above in one pass.\n- Do not make unrelated changes.",
    )
  }

  sections.push("If anything above is still ambiguous, ask before making changes.")
  return sections.join("\n\n")
}
