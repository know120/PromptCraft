import { resolve } from "node:path"
import { loadConfig, loadRulePackFile } from "@promptcraft/cli/config"
import { loadRepoContext } from "@promptcraft/cli/context"
import {
  appendHistoryEntry,
  defaultHistoryPath,
  readHistoryEntries,
} from "@promptcraft/cli/history"
import {
  analyze,
  compileRulePack,
  computeHistoryStats,
  createHistoryEntry,
  formatHistoryHtml,
  formatSummary,
  suggestedPromptFor,
  type Analysis,
} from "@promptcraft/core"

export interface VsCodeReviewSettings {
  weakThreshold: number
  maxFindings: number
  rulesFile?: string
  recordHistory: boolean
  historyFile?: string
  repoRoot?: string
}

export interface VsCodeReviewResult {
  readonly analysis: Analysis
  readonly summary: string
  readonly suggestedPrompt: string
  readonly html: string
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Render a self-contained webview panel for a single prompt review. */
export function renderReviewHtml(
  analysis: Analysis,
  options: { maxFindings?: number } = {},
): string {
  const maxFindings = options.maxFindings ?? 8
  const visible = analysis.findings.slice(0, maxFindings)
  const suggested = suggestedPromptFor(analysis)

  const findingsHtml =
    visible.length === 0
      ? '<p class="ok">No rule-level problems found.</p>'
      : visible
          .map(
            (finding, index) => `<div class="finding sev-${escapeHtml(finding.severity)}">
  <div class="finding-head"><strong>${index + 1}. ${escapeHtml(finding.title)}</strong> <span>${escapeHtml(finding.severity)}</span></div>
  <p>${escapeHtml(finding.detail)}</p>
  <p class="fix"><strong>Fix:</strong> ${escapeHtml(finding.fix)}</p>
</div>`,
          )
          .join("")

  const strengthsHtml =
    analysis.strengths.length === 0
      ? ""
      : `<section><h2>What already works</h2><ul>${analysis.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul></section>`

  const suggestedHtml =
    analysis.findings.length === 0 || !suggested
      ? ""
      : `<section>
  <div class="row"><h2>Suggested prompt</h2><button id="apply-btn" type="button">Apply to editor</button></div>
  <pre>${escapeHtml(suggested)}</pre>
</section>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>PromptCraft Review</title>
<style>
  body { font-family: var(--vscode-font-family, system-ui, sans-serif); color: var(--vscode-editor-foreground, #e2e8f0); background: var(--vscode-editor-background, #0f172a); padding: 18px; line-height: 1.5; }
  .header { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 1px solid #334155; padding-bottom: 10px; margin-bottom: 16px; }
  .score { font-size: 28px; font-weight: 700; }
  .grade { padding: 2px 10px; border-radius: 999px; background: #1e293b; border: 1px solid #475569; font-weight: 600; }
  .finding { border-left: 3px solid #eab308; background: rgba(148,163,184,0.08); padding: 10px 12px; border-radius: 6px; margin-bottom: 10px; }
  .sev-error { border-left-color: #ef4444; }
  .sev-info { border-left-color: #38bdf8; }
  .finding-head { display: flex; justify-content: space-between; gap: 12px; }
  .finding p { margin: 6px 0 0; }
  .fix { color: #93c5fd; }
  .row { display: flex; justify-content: space-between; align-items: center; }
  button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-weight: 600; }
  pre { white-space: pre-wrap; word-break: break-word; background: rgba(15,23,42,0.5); border: 1px solid #334155; border-radius: 8px; padding: 12px; }
  .ok { color: #4ade80; font-weight: 600; }
</style>
</head>
<body>
  <div class="header">
    <div><span class="score">${analysis.score}/100</span> <span class="grade">${analysis.grade}</span></div>
    <div>${escapeHtml(analysis.features.wordCount + " words")}</div>
  </div>
  <section><h2>Findings (${analysis.findings.length})</h2>${findingsHtml}</section>
  ${strengthsHtml}
  ${suggestedHtml}
  <script>
    const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
    const btn = document.getElementById("apply-btn");
    if (btn && vscode) {
      btn.addEventListener("click", () => vscode.postMessage({ type: "applySuggested" }));
    }
  </script>
</body>
</html>`
}

/**
 * Pure controller shared between the VS Code extension entry and unit tests.
 */
export class PromptCraftVsCodeController {
  private lastSuggested: string | undefined

  getLastSuggested(): string | undefined {
    return this.lastSuggested
  }

  async review(
    prompt: string,
    settings: VsCodeReviewSettings,
  ): Promise<VsCodeReviewResult> {
    const trimmed = prompt.trim()
    if (!trimmed) {
      throw new Error("Select a prompt or enter text to review.")
    }

    const config = settings.repoRoot ? await loadConfig(settings.repoRoot) : undefined
    const rulePack = settings.rulesFile
      ? await loadRulePackFile(
          settings.repoRoot ? resolve(settings.repoRoot, settings.rulesFile) : settings.rulesFile,
        )
      : config?.rules
    const rules = rulePack ? compileRulePack(rulePack) : undefined
    const context = await loadRepoContext(trimmed, { repoRoot: settings.repoRoot })
    const weakThreshold = settings.weakThreshold ?? config?.weakThreshold ?? 85
    const maxFindings = settings.maxFindings ?? config?.maxFindings ?? 8

    const analysis = await analyze(trimmed, {
      weakThreshold,
      ...(rules ? { rules } : {}),
      ...(context ? { context } : {}),
    })

    const suggestedPrompt = suggestedPromptFor(analysis)
    this.lastSuggested = analysis.findings.length > 0 ? suggestedPrompt : undefined

    if (settings.recordHistory || config?.recordHistory) {
      const historyFile = settings.historyFile || config?.historyFile || defaultHistoryPath()
      await appendHistoryEntry(
        createHistoryEntry(analysis, { source: "vscode" }),
        historyFile,
      )
    }

    return {
      analysis,
      summary: formatSummary(analysis),
      suggestedPrompt,
      html: renderReviewHtml(analysis, { maxFindings }),
    }
  }

  async renderHistory(historyFile?: string): Promise<string> {
    const entries = await readHistoryEntries({
      filePath: historyFile || defaultHistoryPath(),
    })
    return formatHistoryHtml(entries, computeHistoryStats(entries))
  }
}
