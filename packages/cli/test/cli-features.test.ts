import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { afterEach, describe, expect, it } from "vitest"
import { main } from "../src/cli.js"

const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "promptcraft-cli-feat-"))
  tempDirs.push(dir)
  return dir
}

async function run(argv: string[], stdin = "") {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, {
    stdin: Object.assign(Readable.from([stdin]), { isTTY: false }),
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  })
  return { code, stdout: out.join("\n"), stderr: err.join("\n") }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("repo-aware context in CLI", () => {
  it("verifies referenced files against --repo and flags missing paths", async () => {
    const repo = await tempDir()
    await mkdir(join(repo, "src"), { recursive: true })
    await writeFile(join(repo, "src/exists.ts"), "export const ok = true\n", "utf8")

    const result = await run([
      "review",
      "--repo",
      repo,
      "--json",
      "Update src/exists.ts and src/missing.ts to return ok.",
    ])
    expect(result.code).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      features: { existingFilePaths: string[]; missingFilePaths: string[] }
      findings: Array<{ ruleId: string }>
    }
    expect(parsed.features.existingFilePaths).toEqual(["src/exists.ts"])
    expect(parsed.features.missingFilePaths).toEqual(["src/missing.ts"])
    expect(parsed.findings.map((f) => f.ruleId)).toContain("missing-file")
  })

  it("reads explicitly attached --context files", async () => {
    const dir = await tempDir()
    const file = join(dir, "login.ts")
    await writeFile(file, "export function verifyPassword() {}\n", "utf8")

    const result = await run([
      "review",
      "--context",
      file,
      "--json",
      "Update `verifyPassword` to reject empty strings.",
    ])
    expect(result.code).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      features: { hasAttachedContext: boolean; contextMatchesSymbol: boolean }
      findings: Array<{ ruleId: string }>
    }
    expect(parsed.features.hasAttachedContext).toBe(true)
    expect(parsed.features.contextMatchesSymbol).toBe(true)
    expect(parsed.findings.map((f) => f.ruleId)).not.toContain("no-context")
  })
})

describe("custom rule packs in CLI", () => {
  it("validates and applies a JSON rule pack with --rules", async () => {
    const dir = await tempDir()
    const packPath = join(dir, "rules.json")
    await writeFile(
      packPath,
      JSON.stringify({
        name: "demo",
        rules: [
          {
            id: "no-magic",
            category: "clarity",
            title: "Avoid saying magically",
            weight: 8,
            severity: "warn",
            fix: "Explain the exact mechanism.",
            match: { type: "includes", terms: ["magically"] },
          },
        ],
      }),
      "utf8",
    )

    const valid = await run(["rules", "validate", packPath])
    expect(valid.code).toBe(0)
    expect(valid.stdout).toContain('Valid rule pack "demo"')

    const review = await run([
      "review",
      "--rules",
      packPath,
      "--json",
      "Make login magically faster.",
    ])
    expect(review.code).toBe(0)
    const parsed = JSON.parse(review.stdout) as { findings: Array<{ ruleId: string }> }
    expect(parsed.findings.map((f) => f.ruleId)).toContain("no-magic")
  })

  it("loads .promptcraft.json from --repo", async () => {
    const repo = await tempDir()
    await writeFile(
      join(repo, ".promptcraft.json"),
      JSON.stringify({
        rules: {
          rules: [
            {
              id: "repo-rule",
              category: "context",
              title: "Repo rule hit",
              weight: 5,
              severity: "info",
              fix: "Follow repo convention.",
              match: { type: "includes", terms: ["legacy"] },
            },
          ],
        },
      }),
      "utf8",
    )

    const result = await run(["review", "--repo", repo, "--json", "Migrate legacy auth."])
    expect(result.code).toBe(0)
    const parsed = JSON.parse(result.stdout) as { findings: Array<{ ruleId: string }> }
    expect(parsed.findings.map((f) => f.ruleId)).toContain("repo-rule")
  })

  it("lists built-in rules", async () => {
    const result = await run(["rules", "list"])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain("no-error-details")
    expect(result.stdout).toContain("missing-file")
  })
})

describe("review history in CLI", () => {
  it("records reviews, prints JSON/Markdown/HTML dashboards, and clears history", async () => {
    const dir = await tempDir()
    const historyFile = join(dir, "history.jsonl")
    const htmlOut = join(dir, "dashboard.html")

    await run([
      "review",
      "--history",
      historyFile,
      "--source",
      "claude",
      "fix the login thing, it's broken",
    ])
    await run([
      "review",
      "--history",
      historyFile,
      "--source",
      "codex",
      "Add rate limiting to src/api/login.ts. Return 429 after 5 failures. Done when npm test passes.",
    ])

    const md = await run(["history", "--file", historyFile])
    expect(md.code).toBe(0)
    expect(md.stdout).toContain("2 reviews")
    expect(md.stdout).toContain("claude")
    expect(md.stdout).toContain("codex")

    const json = await run(["history", "--file", historyFile, "--json", "--source", "claude"])
    expect(json.code).toBe(0)
    const parsed = JSON.parse(json.stdout) as { stats: { total: number }; entries: unknown[] }
    expect(parsed.stats.total).toBe(1)

    const html = await run(["history", "--file", historyFile, "--html", "--out", htmlOut])
    expect(html.code).toBe(0)
    expect(await readFile(htmlOut, "utf8")).toContain("PromptCraft Review History")

    const cleared = await run(["history", "--file", historyFile, "--clear"])
    expect(cleared.code).toBe(0)
    const afterClear = await run(["history", "--file", historyFile, "--json"])
    expect(JSON.parse(afterClear.stdout).stats.total).toBe(0)
  })
})
