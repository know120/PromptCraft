import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { PromptCraftVsCodeController } from "../src/controller.js"

const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "promptcraft-vscode-"))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("PromptCraftVsCodeController", () => {
  it("reviews a prompt, escapes HTML, stores the rewrite, and records history", async () => {
    const dir = await tempDir()
    const historyFile = join(dir, "vscode-history.jsonl")
    await writeFile(join(dir, "real.ts"), "export const x = 1\n", "utf8")

    const controller = new PromptCraftVsCodeController()
    const result = await controller.review(
      "<script>x</script> update real.ts and ghost.ts",
      {
        weakThreshold: 85,
        maxFindings: 8,
        recordHistory: true,
        historyFile,
        repoRoot: dir,
      },
    )

    expect(result.analysis.findings.map((f) => f.ruleId)).toContain("missing-file")
    expect(result.html).toContain("PromptCraft Review")
    expect(result.html).toContain("Apply to editor")
    expect(result.html).not.toContain("<script>x</script>")
    expect(controller.getLastSuggested()).toContain("## Task")

    const historyHtml = await controller.renderHistory(historyFile)
    expect(historyHtml).toContain("PromptCraft Review History")
    expect(historyHtml).toContain("vscode")
  })
})
