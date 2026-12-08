import { describeTasks } from "./rewrite.js"
import { gradeFor } from "./analyze.js"
import type { Analysis, Finding, Severity } from "./types.js"

export interface ReportOptions {
  /** Maximum number of findings to print. Defaults to 8. */
  maxFindings?: number
  /** Include the improved prompt block. Defaults to true. */
  showImprovedPrompt?: boolean
  /** Include quoted evidence under each finding. Defaults to true. */
  showEvidence?: boolean
  /** Extra line at the end, e.g. how to apply the rewrite. */
  footer?: string
}

const SEVERITY_LABEL: Record<Severity, string> = {
  error: "high impact",
  warn: "worth fixing",
  info: "minor",
}

function progressBar(score: number, width = 12): string {
  const filled = Math.round((score / 100) * width)
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}  ${score}/100`
}

function quote(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/** Pick a fence longer than any backtick run inside the block. */
function fenceFor(text: string): string {
  let longest = 0
  for (const match of text.matchAll(/`+/g)) {
    longest = Math.max(longest, match[0].length)
  }
  return "`".repeat(Math.max(3, longest + 1))
}

/**
 * Render the body of a single-prompt report: the detected task, findings,
 * strengths, suggested prompt, model review, and footer. The score header is added by
 * the callers so session reports can reuse it per prompt.
 */
function renderBody(analysis: Analysis, options: ReportOptions): string[] {
  const maxFindings = options.maxFindings ?? 8
  const showEvidence = options.showEvidence ?? true
  const lines: string[] = []

  const detected = describeTasks(analysis.features)
  const words = analysis.features.wordCount
  lines.push(`Detected: **${detected}**${words > 0 ? ` · ${words} words` : ""}`)
  lines.push("")

  if (analysis.findings.length === 0) {
    lines.push(
      "No rule-level problems found. The prompt states a goal, grounds it in code, and defines success.",
    )
  } else {
    const errors = analysis.findings.filter((finding) => finding.severity === "error").length
    const summary =
      errors > 0
        ? `${analysis.findings.length} issue${analysis.findings.length === 1 ? "" : "s"} · ${errors} high impact`
        : `${analysis.findings.length} issue${analysis.findings.length === 1 ? "" : "s"}`
    lines.push(`### What to fix · ${summary}`)
    lines.push("")

    const visible = analysis.findings.slice(0, maxFindings)
    visible.forEach((finding, index) => {
      lines.push(
        `**${index + 1}. ${finding.title}** · ${SEVERITY_LABEL[finding.severity]}`,
      )
      lines.push(finding.detail)
      lines.push(`→ **Fix:** ${finding.fix}`)
      if (showEvidence && finding.evidence) {
        lines.push(`> ${quote(finding.evidence)}`)
      }
      lines.push("")
    })

    const hidden = analysis.findings.length - visible.length
    if (hidden > 0) {
      lines.push(`_${hidden} lower-priority note${hidden === 1 ? "" : "s"} not shown._`)
      lines.push("")
    }
  }

  if (analysis.strengths.length > 0) {
    lines.push("### What already works")
    for (const strength of analysis.strengths) lines.push(`- ${strength}`)
    lines.push("")
  }

  const rewritten = analysis.llm?.rewrittenPrompt
  const improved = rewritten ?? analysis.improvedPrompt
  // A prompt with no findings needs no rewrite. Showing the heuristic
  // template for it reads like a suggestion but only restates the prompt.
  const worthShowing = Boolean(rewritten) || analysis.findings.length > 0
  if (options.showImprovedPrompt !== false && improved && worthShowing) {
    lines.push(rewritten ? "### Suggested prompt (model rewrite)" : "### Suggested prompt")
    const fence = fenceFor(improved)
    lines.push(`${fence}text`)
    lines.push(improved)
    lines.push(fence)
    lines.push("")
  }

  if (analysis.llm) {
    lines.push("### Deeper review (model)")
    lines.push(analysis.llm.summary)
    if (analysis.llm.issues.length > 0) {
      lines.push("")
      for (const issue of analysis.llm.issues) {
        lines.push(`- **${issue.title}** — ${issue.detail}`)
        if (issue.fix) lines.push(`  _Fix:_ ${issue.fix}`)
      }
      lines.push("")
    }
  }

  if (analysis.llmError) {
    const firstLine = analysis.llmError.split("\n")[0]?.trim() ?? ""
    const message =
      firstLine.length > 240 ? `${firstLine.slice(0, 237)}...` : firstLine
    lines.push(`> Model review unavailable: ${message}`)
    lines.push("")
  }

  if (options.footer) {
    lines.push(options.footer)
    lines.push("")
  }

  return lines
}

/**
 * Render a review as Markdown. Kept presentation-only so the same text works
 * in a terminal, in OpenCode's transcript, and on a web page.
 */
export function formatReport(
  analysis: Analysis,
  options: ReportOptions = {},
): string {
  const lines: string[] = [
    `## PromptCraft — ${analysis.score}/100 (${analysis.grade})`,
    `\`${progressBar(analysis.score)}\``,
    "",
    ...renderBody(analysis, options),
  ]
  return lines.join("\n").trim()
}

export interface SessionReportEntry {
  readonly prompt: string
  readonly analysis: Analysis
}

export interface SessionReport {
  readonly entries: readonly SessionReportEntry[]
  /** Mean score across the entries, rounded to a whole number. */
  readonly averageScore: number
}

/**
 * Render a whole-session review: one entry per prompt plus the average. Used
 * by adapters that analyze every prompt of a session at once.
 */
export function formatSessionReport(
  report: SessionReport,
  options: ReportOptions = {},
): string {
  const lines: string[] = [
    `## PromptCraft — session review · ${report.entries.length} prompt${report.entries.length === 1 ? "" : "s"} · average ${report.averageScore}/100 (${gradeFor(report.averageScore)})`,
    "",
  ]

  report.entries.forEach((entry, index) => {
    lines.push(`### Prompt ${index + 1} · ${entry.analysis.score}/100 (${entry.analysis.grade})`)
    lines.push("")
    lines.push(`> ${quote(entry.prompt)}`)
    lines.push("")
    lines.push(...renderBody(entry.analysis, { ...options, footer: undefined }))
    lines.push("")
  })

  if (options.footer) {
    lines.push(options.footer)
    lines.push("")
  }

  return lines.join("\n").trim()
}

/** A one-line verdict, useful for status bars and CI annotations. */
export function formatSummary(analysis: Analysis): string {
  const top = analysis.findings[0]
  const suffix = top ? ` · top issue: ${top.title}` : ""
  return `PromptCraft ${analysis.score}/100 (${analysis.grade})${suffix}`
}

export type { Finding }
