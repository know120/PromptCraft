import type { Analysis, Grade, TaskType } from "./types.js"

export interface HistoryEntry {
  readonly id: string
  readonly timestamp: string
  readonly score: number
  readonly grade: Grade
  readonly prompt: string
  readonly source?: string
  readonly topRuleId?: string
  readonly topIssue?: string
  readonly ruleIds: readonly string[]
  readonly issueTitles?: Readonly<Record<string, string>>
  readonly taskTypes: readonly TaskType[]
  readonly isWeak: boolean
}

export interface HistoryIssueStat {
  readonly ruleId: string
  readonly title: string
  readonly count: number
}

export interface HistoryStats {
  readonly total: number
  readonly averageScore: number
  readonly minScore: number
  readonly maxScore: number
  readonly weakCount: number
  readonly weakRate: number
  readonly trend: "improving" | "declining" | "steady" | "insufficient"
  readonly topIssues: readonly HistoryIssueStat[]
  readonly gradeDistribution: Readonly<Record<Grade, number>>
  readonly bySource: Readonly<Record<string, number>>
}

let entrySeq = 0

function nextId(): string {
  entrySeq += 1
  return `pc-${Date.now().toString(36)}-${entrySeq.toString(36)}`
}

/** Build a serializable history record from a completed analysis. */
export function createHistoryEntry(
  analysis: Analysis,
  meta: { id?: string; timestamp?: string; source?: string } = {},
): HistoryEntry {
  const top = analysis.findings[0]
  const issueTitles: Record<string, string> = {}
  for (const finding of analysis.findings) {
    issueTitles[finding.ruleId] = finding.title
  }
  return {
    id: meta.id ?? nextId(),
    timestamp: meta.timestamp ?? new Date().toISOString(),
    score: analysis.score,
    grade: analysis.grade,
    prompt: analysis.prompt.trim().slice(0, 500),
    ...(meta.source ? { source: meta.source } : {}),
    ...(top ? { topRuleId: top.ruleId, topIssue: top.title } : {}),
    ruleIds: analysis.findings.map((finding) => finding.ruleId),
    ...(Object.keys(issueTitles).length > 0 ? { issueTitles } : {}),
    taskTypes: [...analysis.features.taskTypes],
    isWeak: analysis.isWeak,
  }
}

/** Aggregate statistics across review history entries. */
export function computeHistoryStats(entries: readonly HistoryEntry[]): HistoryStats {
  const gradeDistribution: Record<Grade, number> = { A: 0, B: 0, C: 0, D: 0, F: 0 }
  const bySource: Record<string, number> = {}

  if (entries.length === 0) {
    return {
      total: 0,
      averageScore: 0,
      minScore: 0,
      maxScore: 0,
      weakCount: 0,
      weakRate: 0,
      trend: "insufficient",
      topIssues: [],
      gradeDistribution,
      bySource,
    }
  }

  let sum = 0
  let minScore = 100
  let maxScore = 0
  let weakCount = 0
  const issueCounts = new Map<string, { title: string; count: number }>()

  for (const entry of entries) {
    sum += entry.score
    if (entry.score < minScore) minScore = entry.score
    if (entry.score > maxScore) maxScore = entry.score
    if (entry.isWeak) weakCount += 1
    gradeDistribution[entry.grade] = (gradeDistribution[entry.grade] ?? 0) + 1
    const src = entry.source ?? "unknown"
    bySource[src] = (bySource[src] ?? 0) + 1

    for (const ruleId of entry.ruleIds) {
      const title =
        entry.issueTitles?.[ruleId] ??
        (entry.topRuleId === ruleId && entry.topIssue ? entry.topIssue : ruleId)
      const current = issueCounts.get(ruleId)
      if (current) current.count += 1
      else issueCounts.set(ruleId, { title, count: 1 })
    }
  }

  const ordered = [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  let trend: HistoryStats["trend"] = "insufficient"
  if (ordered.length >= 4) {
    const mid = Math.floor(ordered.length / 2)
    const firstHalf = ordered.slice(0, mid)
    const secondHalf = ordered.slice(mid)
    const avgFirst = firstHalf.reduce((acc, e) => acc + e.score, 0) / firstHalf.length
    const avgSecond = secondHalf.reduce((acc, e) => acc + e.score, 0) / secondHalf.length
    const delta = avgSecond - avgFirst
    if (delta >= 5) trend = "improving"
    else if (delta <= -5) trend = "declining"
    else trend = "steady"
  }

  const topIssues = [...issueCounts.entries()]
    .map(([ruleId, value]) => ({ ruleId, title: value.title, count: value.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)

  return {
    total: entries.length,
    averageScore: Math.round(sum / entries.length),
    minScore,
    maxScore,
    weakCount,
    weakRate: Math.round((weakCount / entries.length) * 100),
    trend,
    topIssues,
    gradeDistribution,
    bySource,
  }
}

function preview(text: string, max = 72): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}

/** Render a concise Markdown summary of cross-session review history. */
export function formatHistoryReport(
  entries: readonly HistoryEntry[],
  stats: HistoryStats = computeHistoryStats(entries),
): string {
  if (entries.length === 0) {
    return [
      "## PromptCraft — History",
      "",
      "No reviews recorded yet. Run `promptcraft review --record ...` to start tracking.",
    ].join("\n")
  }

  const lines: string[] = [
    `## PromptCraft — History · ${stats.total} review${stats.total === 1 ? "" : "s"} · average ${stats.averageScore}/100`,
    "",
    `- Range: **${stats.minScore}–${stats.maxScore}**`,
    `- Weak prompts: **${stats.weakCount}/${stats.total}** (${stats.weakRate}%)`,
    `- Trend: **${stats.trend}**`,
    `- Grades: A:${stats.gradeDistribution.A} · B:${stats.gradeDistribution.B} · C:${stats.gradeDistribution.C} · D:${stats.gradeDistribution.D} · F:${stats.gradeDistribution.F}`,
    "",
  ]

  if (stats.topIssues.length > 0) {
    lines.push("### Recurring issues")
    for (const issue of stats.topIssues.slice(0, 5)) {
      lines.push(`- **${issue.title}** (\`${issue.ruleId}\`) — ${issue.count}x`)
    }
    lines.push("")
  }

  lines.push("### Recent reviews")
  const recent = [...entries]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 15)
  for (const entry of recent) {
    const src = entry.source ? ` · ${entry.source}` : ""
    const date = entry.timestamp.slice(0, 16).replace("T", " ")
    const issue = entry.topIssue ? ` · ${entry.topIssue}` : ""
    lines.push(`- **${entry.score}/100 (${entry.grade})** · ${date}${src}${issue} — "${preview(entry.prompt)}"`)
  }

  return lines.join("\n").trim()
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function sparklineSvg(entries: readonly HistoryEntry[]): string {
  const ordered = [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp)).slice(-30)
  if (ordered.length < 2) return '<p class="muted">Record at least 2 reviews to see score trend.</p>'
  const width = 560
  const height = 110
  const pad = 10
  const points = ordered
    .map((entry, idx) => {
      const x = pad + (idx / (ordered.length - 1)) * (width - pad * 2)
      const y = height - pad - (entry.score / 100) * (height - pad * 2)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(" ")
  return [
    `<svg viewBox="0 0 ${width} ${height}" class="sparkline" role="img" aria-label="Prompt score trend">`,
    `<line x1="${pad}" y1="${height - pad - 0.85 * (height - pad * 2)}" x2="${width - pad}" y2="${height - pad - 0.85 * (height - pad * 2)}" stroke="#4ade80" stroke-dasharray="4 4" stroke-opacity="0.5" />`,
    `<polyline fill="none" stroke="#60a5fa" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${points}" />`,
    `</svg>`,
  ].join("")
}

/** Render a self-contained HTML dashboard for cross-session review history. */
export function formatHistoryHtml(
  entries: readonly HistoryEntry[],
  stats: HistoryStats = computeHistoryStats(entries),
): string {
  const grades: Grade[] = ["A", "B", "C", "D", "F"]
  const gradeBars = grades
    .map((grade) => {
      const count = stats.gradeDistribution[grade]
      const pct = stats.total === 0 ? 0 : Math.round((count / stats.total) * 100)
      return `<div class="bar-row"><span class="bar-label">${grade}</span><div class="bar-track"><div class="bar-fill grade-${grade.toLowerCase()}" style="width:${pct}%"></div></div><span class="bar-val">${count}</span></div>`
    })
    .join("")

  const issueRows =
    stats.topIssues.length === 0
      ? '<p class="muted">No issues recorded.</p>'
      : `<ul>${stats.topIssues
          .map(
            (issue) =>
              `<li><strong>${escapeHtml(issue.title)}</strong> <code>${escapeHtml(issue.ruleId)}</code> — ${issue.count}x</li>`,
          )
          .join("")}</ul>`

  const recentRows = [...entries]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 50)
    .map(
      (entry) =>
        `<tr><td>${escapeHtml(entry.timestamp.slice(0, 16).replace("T", " "))}</td><td><span class="badge grade-${entry.grade.toLowerCase()}">${entry.score} (${entry.grade})</span></td><td>${escapeHtml(entry.source ?? "-")}</td><td>${escapeHtml(entry.topIssue ?? "-")}</td><td class="prompt-cell">${escapeHtml(preview(entry.prompt, 110))}</td></tr>`,
    )
    .join("")

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>PromptCraft Review History</title>
<style>
  :root { color-scheme: dark light; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 24px; background: #0f172a; color: #e2e8f0; }
  .wrap { max-width: 980px; margin: 0 auto; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  .sub { color: #94a3b8; margin: 0 0 20px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px; }
  .card .label { color: #94a3b8; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
  .card .value { font-size: 28px; font-weight: 700; margin-top: 4px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 20px; }
  .panel { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 16px; }
  .panel h2 { margin: 0 0 12px; font-size: 15px; color: #cbd5e1; }
  .sparkline { width: 100%; height: auto; display: block; }
  .bar-row { display: grid; grid-template-columns: 20px 1fr 32px; gap: 8px; align-items: center; margin: 6px 0; }
  .bar-track { background: #0f172a; border-radius: 999px; height: 10px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; }
  .grade-a { background: #22c55e; color: #052e16; }
  .grade-b { background: #84cc16; color: #1a2e05; }
  .grade-c { background: #eab308; color: #422006; }
  .grade-d { background: #f97316; color: #431407; }
  .grade-f { background: #ef4444; color: #fff; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-weight: 600; font-size: 12px; }
  ul { margin: 0; padding-left: 18px; line-height: 1.7; }
  code { background: #0f172a; padding: 1px 5px; border-radius: 4px; font-size: 12px; color: #93c5fd; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #334155; vertical-align: top; }
  th { color: #94a3b8; font-weight: 600; }
  .prompt-cell { max-width: 380px; color: #cbd5e1; }
  .muted { color: #94a3b8; }
</style>
</head>
<body>
<div class="wrap">
  <h1>PromptCraft Review History</h1>
  <p class="sub">${stats.total} review${stats.total === 1 ? "" : "s"} recorded · trend: <strong>${escapeHtml(stats.trend)}</strong></p>
  <div class="cards">
    <div class="card"><div class="label">Average score</div><div class="value">${stats.averageScore}/100</div></div>
    <div class="card"><div class="label">Total reviews</div><div class="value">${stats.total}</div></div>
    <div class="card"><div class="label">Weak rate</div><div class="value">${stats.weakRate}%</div></div>
    <div class="card"><div class="label">Range</div><div class="value">${stats.minScore}–${stats.maxScore}</div></div>
  </div>
  <div class="grid">
    <div class="panel"><h2>Score trend (last 30)</h2>${sparklineSvg(entries)}</div>
    <div class="panel"><h2>Grade distribution</h2>${gradeBars}</div>
  </div>
  <div class="panel" style="margin-bottom:20px"><h2>Recurring issues</h2>${issueRows}</div>
  <div class="panel">
    <h2>Recent reviews</h2>
    ${
      entries.length === 0
        ? '<p class="muted">No reviews recorded yet.</p>'
        : `<table><thead><tr><th>Time</th><th>Score</th><th>Source</th><th>Top issue</th><th>Prompt</th></tr></thead><tbody>${recentRows}</tbody></table>`
    }
  </div>
</div>
</body>
</html>`
}
