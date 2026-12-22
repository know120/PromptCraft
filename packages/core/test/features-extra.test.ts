import { describe, expect, it } from "vitest"
import {
  analyzePrompt,
  compileRulePack,
  computeHistoryStats,
  createHistoryEntry,
  defaultRules,
  extractFeatures,
  formatHistoryHtml,
  formatHistoryReport,
  resolveRules,
  validateRulePack,
} from "@promptcraft/core"

describe("repo-aware context", () => {
  it("treats attached files as grounding context so no-context passes", () => {
    const prompt = "Add rate limiting after 5 failed attempts and return HTTP 429."
    const withoutContext = analyzePrompt(prompt)
    expect(withoutContext.findings.map((f) => f.ruleId)).toContain("no-context")

    const withContext = analyzePrompt(prompt, {
      context: {
        files: [{ path: "src/api/login.ts", content: "export function login() {}", exists: true }],
      },
    })
    expect(withContext.features.hasAttachedContext).toBe(true)
    expect(withContext.features.attachedFilePaths).toEqual(["src/api/login.ts"])
    expect(withContext.findings.map((f) => f.ruleId)).not.toContain("no-context")
    expect(withContext.improvedPrompt).toContain("`src/api/login.ts`")
  })

  it("flags referenced files missing from repo context", () => {
    const prompt = "Update `src/missing.ts` and `src/real.ts` to validate input."
    const analysis = analyzePrompt(prompt, {
      context: {
        existingPaths: ["src/real.ts"],
      },
    })
    expect(analysis.features.existingFilePaths).toEqual(["src/real.ts"])
    expect(analysis.features.missingFilePaths).toEqual(["src/missing.ts"])
    expect(analysis.findings.map((f) => f.ruleId)).toContain("missing-file")
    expect(analysis.improvedPrompt).toContain("Verify missing paths")
    expect(analysis.improvedPrompt).toContain("`src/missing.ts`")
  })

  it("detects inline code symbols present in attached file content", () => {
    const features = extractFeatures("Update `refreshToken()` to handle expiry.", {
      files: [
        {
          path: "src/auth.ts",
          content: "export async function refreshToken(tok: string) { return tok }",
          exists: true,
        },
      ],
    })
    expect(features.contextMatchesSymbol).toBe(true)
  })
})

describe("custom rule packs", () => {
  it("validates and compiles regex, includes, minWords, and maxWords rules", () => {
    const pack = validateRulePack({
      name: "team-pack",
      extends: "default",
      disable: ["filler"],
      rules: [
        {
          id: "no-todo-marker",
          category: "clarity",
          title: "Unresolved TODO marker",
          weight: 6,
          severity: "warn",
          fix: "Replace TODO with concrete instructions.",
          match: { type: "regex", pattern: "\\bTODO\\b", mode: "forbid" },
        },
        {
          id: "require-ticket",
          category: "context",
          title: "Missing ticket ID",
          weight: 5,
          severity: "info",
          fix: "Include a Jira ticket like PROJ-123.",
          match: { type: "regex", pattern: "\\b[A-Z]+-\\d+\\b", mode: "require" },
        },
        {
          id: "no-yolo",
          category: "scope",
          title: "Avoid yolo wording",
          weight: 4,
          severity: "warn",
          fix: "State explicit scope and checks.",
          match: { type: "includes", terms: ["just ship it", "yolo"], mode: "forbid" },
        },
        {
          id: "brief-prompts",
          category: "scope",
          title: "Too wordy for team limit",
          weight: 3,
          severity: "info",
          fix: "Trim under 10 words.",
          match: { type: "maxWords", value: 10 },
        },
      ],
    })

    const rules = compileRulePack(pack)
    expect(rules.some((rule) => rule.id === "filler")).toBe(false)
    expect(rules.length).toBe(defaultRules.length - 1 + 4)

    const result = analyzePrompt(
      "Please TODO just ship it across the login handler and keep everything working fine today.",
      { rules },
    )
    const ids = result.findings.map((f) => f.ruleId)
    expect(ids).toContain("no-todo-marker")
    expect(ids).toContain("require-ticket")
    expect(ids).toContain("no-yolo")
    expect(ids).toContain("brief-prompts")
    expect(ids).not.toContain("filler")
  })

  it("supports extends: none for standalone rule packs", () => {
    const rules = resolveRules({
      extends: "none",
      rules: [
        {
          id: "min-length",
          category: "context",
          title: "Needs more words",
          weight: 10,
          severity: "error",
          fix: "Write at least 5 words.",
          match: { type: "minWords", value: 5 },
        },
      ],
    })
    expect(rules).toHaveLength(1)
    expect(analyzePrompt("hi", { rules }).score).toBe(0)
    expect(analyzePrompt("fix login handler in auth.ts", { rules }).score).toBe(100)
  })

  it("rejects invalid rule packs with clear errors", () => {
    expect(() => validateRulePack(null)).toThrow(/JSON object/)
    expect(() =>
      validateRulePack({
        rules: [
          {
            id: "bad-regex",
            category: "clarity",
            title: "Bad regex",
            weight: 5,
            severity: "warn",
            fix: "Fix it.",
            match: { type: "regex", pattern: "[" },
          },
        ],
      }),
    ).toThrow(/invalid regex/)
  })
})

describe("review history", () => {
  it("creates entries, computes stats and trend, and renders markdown + HTML", () => {
    const weak = analyzePrompt("fix the login thing, it's broken")
    const strong = analyzePrompt(
      "Add rate limiting to `src/api/login.ts`. Return HTTP 429 after 5 failed attempts.\n\nAcceptance criteria:\n- 6th attempt returns 429\n- `npm test` passes\nDo not change success response.",
    )

    const entries = [
      createHistoryEntry(weak, { id: "1", timestamp: "2026-12-01T10:00:00.000Z", source: "cli" }),
      createHistoryEntry(weak, { id: "2", timestamp: "2026-12-02T10:00:00.000Z", source: "cli" }),
      createHistoryEntry(strong, { id: "3", timestamp: "2026-12-03T10:00:00.000Z", source: "mcp" }),
      createHistoryEntry(strong, { id: "4", timestamp: "2026-12-04T10:00:00.000Z", source: "opencode" }),
    ]

    const stats = computeHistoryStats(entries)
    expect(stats.total).toBe(4)
    expect(stats.weakCount).toBe(2)
    expect(stats.trend).toBe("improving")
    expect(stats.bySource).toEqual({ cli: 2, mcp: 1, opencode: 1 })
    expect(stats.topIssues.length).toBeGreaterThan(0)

    const md = formatHistoryReport(entries, stats)
    expect(md).toContain("## PromptCraft — History · 4 reviews")
    expect(md).toContain("Trend: **improving**")
    expect(md).toContain("### Recurring issues")

    const html = formatHistoryHtml(entries, stats)
    expect(html).toContain("<!doctype html>")
    expect(html).toContain("PromptCraft Review History")
    expect(html).toContain("<svg")
  })

  it("escapes HTML inside history dashboard prompt previews", () => {
    const xss = analyzePrompt("<script>alert('xss')</script> fix login")
    const entry = createHistoryEntry(xss, { id: "xss", timestamp: "2026-12-01T00:00:00.000Z" })
    const html = formatHistoryHtml([entry])
    expect(html).not.toContain("<script>alert")
    expect(html).toContain("&lt;script&gt;alert")
  })
})
