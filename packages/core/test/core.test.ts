import { describe, expect, it } from "vitest"
import {
  DEFAULT_WEAK_THRESHOLD,
  analyze,
  analyzePrompt,
  analyzePrompts,
  extractFeatures,
  formatReport,
  formatSessionReport,
  isWeakPrompt,
  normalizeAsk,
  parseLlmReview,
  suggestedPromptFor,
  type LlmProvider,
} from "@promptcraft/core"

const GOOD_PROMPT = [
  "Add rate limiting to `src/api/login.ts`. After 5 failed attempts from the same IP within 10 minutes, return HTTP 429 with a `Retry-After` header.",
  "",
  "Acceptance criteria:",
  "- [ ] The 6th attempt within the window returns 429",
  "- [ ] The counter resets after 10 minutes",
  "- [ ] `npm test` passes",
  "",
  "Do not change the response body for successful logins.",
].join("\n")

const BAD_PROMPT = "fix the login thing, it's broken, maybe improve it somehow"

const BUG_PROMPT = [
  "Fix `src/auth/session.ts`: `refreshToken()` returns undefined after the token expires.",
  "",
  "Error:",
  "```",
  "TypeError: Cannot read properties of undefined (reading 'exp')",
  "    at refreshToken (src/auth/session.ts:42:18)",
  "```",
  "",
  "Expected: refreshToken returns a new token. Actual: it returns undefined.",
  "",
  "Done when `npm test` passes.",
].join("\n")

function fakeProvider(text: string, onCall?: () => void): LlmProvider {
  return {
    name: "fake",
    async complete() {
      onCall?.()
      return text
    },
  }
}

describe("extractFeatures", () => {
  it("finds file paths with and without directories", () => {
    const features = extractFeatures("Please fix `src/auth/login.ts` and also login.py")
    expect(features.filePaths).toContain("src/auth/login.ts")
    expect(features.filePaths).toContain("login.py")
    expect(features.hasFilePath).toBe(true)
  })

  it("finds file paths followed by sentence punctuation", () => {
    const features = extractFeatures("Add rate limiting to src/api/login.ts. Then run the tests.")
    expect(features.filePaths).toContain("src/api/login.ts")
    expect(features.hasFilePath).toBe(true)
  })

  it("recognises pasted error output", () => {
    const features = extractFeatures(
      "TypeError: bad call\n    at run (src/a.ts:1:2)",
    )
    expect(features.hasErrorOutput).toBe(true)
  })

  it("needs both current and expected behaviour before calling them stated", () => {
    expect(extractFeatures("it's broken").hasCurrentVsExpected).toBe(false)
    expect(
      extractFeatures("It returns undefined; it should return a token").hasCurrentVsExpected,
    ).toBe(true)
    expect(extractFeatures(BUG_PROMPT).hasCurrentVsExpected).toBe(true)
  })

  it("detects a bug report and its missing pieces", () => {
    const features = extractFeatures(BAD_PROMPT)
    expect(features.taskTypes).toContain("bug")
    expect(features.ambiguousReferences.length).toBeGreaterThan(0)
    expect(features.hedgeTerms).toContain("maybe")
  })
})

describe("analyzePrompt", () => {
  it("rewards a prompt with context, criteria, and constraints", () => {
    const result = analyzePrompt(GOOD_PROMPT)
    expect(result.score).toBeGreaterThanOrEqual(90)
    expect(result.grade).toBe("A")
    expect(result.findings.map((finding) => finding.ruleId)).not.toContain(
      "no-acceptance",
    )
  })

  it("flags the obvious mistakes in a vague prompt", () => {
    const result = analyzePrompt(BAD_PROMPT)
    const ids = result.findings.map((finding) => finding.ruleId)

    expect(result.score).toBeLessThan(40)
    expect(result.grade).toBe("F")
    expect(ids).toContain("vague-task")
    expect(ids).toContain("ambiguous-reference")
    expect(ids).toContain("no-error-details")
    expect(ids).toContain("no-current-vs-expected")
    expect(ids).toContain("no-acceptance")
    expect(ids).toContain("no-verification")
  })

  it("does not demand an error paste when one is included", () => {
    const result = analyzePrompt(BUG_PROMPT)
    const ids = result.findings.map((finding) => finding.ruleId)

    expect(ids).not.toContain("no-error-details")
    expect(ids).not.toContain("no-context")
    expect(ids).not.toContain("no-acceptance")
    expect(result.score).toBeGreaterThan(70)
  })

  it("detects several jobs packed into one sentence", () => {
    const result = analyzePrompt(
      "Add a dark mode toggle, fix the broken login form, refactor the settings page, and update the docs.",
    )
    expect(result.findings.map((finding) => finding.ruleId)).toContain("multi-task")
  })

  it("returns a grade F for an empty prompt", () => {
    const result = analyzePrompt("   ")
    expect(result.score).toBe(0)
    expect(result.findings[0]?.ruleId).toBe("empty-prompt")
  })

  it("sorts findings by weight", () => {
    const weights = analyzePrompt(BAD_PROMPT).findings.map(
      (finding) => finding.weight,
    )
    const sorted = [...weights].sort((a, b) => b - a)
    expect(weights).toEqual(sorted)
  })

  it("marks weak prompts using the threshold and exposes the suggested prompt", async () => {
    const weak = analyzePrompt(BAD_PROMPT)
    const strong = analyzePrompt(GOOD_PROMPT)

    expect(weak.isWeak).toBe(true)
    expect(isWeakPrompt(weak, DEFAULT_WEAK_THRESHOLD)).toBe(true)
    expect(strong.isWeak).toBe(false)
    expect(analyzePrompt(BAD_PROMPT, { weakThreshold: 20 }).isWeak).toBe(false)

    const withModel = await analyze(BAD_PROMPT, {
      llm: fakeProvider(
        JSON.stringify({
          summary: "Needs specifics.",
          issues: [],
          rewrittenPrompt: "Fix refreshToken in src/auth/session.ts so expired tokens refresh cleanly.",
        }),
      ),
      llmMode: "always",
    })
    expect(suggestedPromptFor(withModel)).toBe(
      "Fix refreshToken in src/auth/session.ts so expired tokens refresh cleanly.",
    )
    expect(suggestedPromptFor(weak)).toBe(weak.improvedPrompt)
  })
})

describe("improved prompt", () => {
  it("adds the sections the original prompt is missing", () => {
    const result = analyzePrompt(BAD_PROMPT)
    expect(result.improvedPrompt).toContain("## Task")
    expect(result.improvedPrompt).toContain("## Context")
    expect(result.improvedPrompt).toContain("## Done when")
    expect(result.improvedPrompt).toContain("ask before making changes")
  })

  it("suggests a prompt that can be sent as-is, without placeholders", () => {
    const result = analyzePrompt(BAD_PROMPT)
    expect(result.improvedPrompt).not.toMatch(/<[^>]+>/)
    expect(result.improvedPrompt).toContain("locate the files this change touches")
    expect(result.improvedPrompt).toContain("The existing tests and build checks pass")
  })

  it("strips pleasantries and hedges from the ask", () => {
    expect(normalizeAsk("Could you please maybe improve the login flow, thanks")).toBe(
      "Improve the login flow",
    )
  })
})

describe("analyzePrompts", () => {
  it("analyzes each prompt and keeps the order", async () => {
    const results = await analyzePrompts(["fix the login thing, it's broken"], [])
    expect(results).toHaveLength(1)
    expect(results[0]!.score).toBeLessThan(50)
  })
})

describe("formatSessionReport", () => {
  it("renders one section per prompt plus the average", () => {
    const sessions = formatSessionReport({
      entries: [
        { prompt: "fix the login thing, it's broken, maybe improve it somehow", analysis: analyzePrompt("fix the login thing, it's broken, maybe improve it somehow") },
        { prompt: "Add rate limiting to `src/api/login.ts`.", analysis: analyzePrompt("Add rate limiting to `src/api/login.ts`.") },
      ],
      averageScore: 55,
    })
    expect(sessions).toContain("## PromptCraft — session review · 2 prompts · average 55/100 (D)")
    expect(sessions).toContain("### Prompt 1 · 31/100 (F)")
    expect(sessions).toContain("### Prompt 2")
    expect(sessions).toContain("> Add rate limiting to `src/api/login.ts`.")
  })
})

describe("formatReport", () => {
  it("renders score, findings, and the suggested prompt", () => {
    const report = formatReport(analyzePrompt(BAD_PROMPT))
    expect(report).toContain("## PromptCraft")
    expect(report).toContain("/100 (F)")
    expect(report).toContain("### What to fix")
    expect(report).toContain("### Suggested prompt")
    expect(report).not.toContain("<path/to/file>")
  })

  it("omits the suggested prompt when there is nothing to fix", () => {
    const report = formatReport(analyzePrompt(GOOD_PROMPT))
    expect(report).not.toContain("### Suggested prompt")
  })

  it("mentions the model rewrite when one exists", async () => {
    const result = await analyze(BAD_PROMPT, {
      llm: fakeProvider(
        JSON.stringify({
          summary: "The ask is too vague.",
          issues: [],
          rewrittenPrompt: "Rewrite the login handler to reject expired tokens.",
        }),
      ),
      llmMode: "always",
    })
    expect(formatReport(result)).toContain("model rewrite")
    expect(formatReport(result)).toContain("reject expired tokens")
  })
})

describe("LLM review", () => {
  it("parses fenced JSON", () => {
    const review = parseLlmReview(
      'Here you go:\n```json\n{"summary":"ok","issues":[{"title":"t","detail":"d","fix":"f","severity":"error"}]}\n```',
    )
    expect(review.summary).toBe("ok")
    expect(review.issues[0]).toMatchObject({ title: "t", severity: "error" })
  })

  it("rejects a response with no JSON", () => {
    expect(() => parseLlmReview("no idea")).toThrow(/JSON/)
  })

  it("skips the model when auto mode sees a strong prompt", async () => {
    let called = false
    const result = await analyze(GOOD_PROMPT, {
      llm: fakeProvider("{}", () => {
        called = true
      }),
      llmMode: "auto",
    })
    expect(called).toBe(false)
    expect(result.llm).toBeUndefined()
  })

  it("keeps the heuristic result when the model fails", async () => {
    const result = await analyze(BAD_PROMPT, {
      llm: {
        name: "broken",
        async complete() {
          throw new Error("provider is down")
        },
      },
      llmMode: "always",
    })
    expect(result.llmError).toContain("provider is down")
    expect(result.score).toBeGreaterThan(0)
    expect(result.findings.length).toBeGreaterThan(0)
  })

  it("shows only the first line of a model error", async () => {
    const result = await analyze(BAD_PROMPT, {
      llm: {
        name: "broken",
        async complete() {
          throw new Error("Free usage limit reached.\nCause: quota\ndetails: ...")
        },
      },
      llmMode: "always",
    })
    const report = formatReport(result)
    expect(report).toContain("Free usage limit reached.")
    expect(report).not.toContain("Cause: quota")
  })
})
