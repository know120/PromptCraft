import { describe, expect, it, vi } from "vitest"
import { readOptions } from "../src/options.js"

describe("readOptions", () => {
  it("defaults historyCommand and recordHistory", () => {
    const options = readOptions({})
    expect(options.historyCommand).toBe("prompt-history")
    expect(options.recordHistory).toBe(true)
    expect(options.rulePack).toBeUndefined()
  })

  it("validates a rule pack from plugin options and ignores invalid packs", () => {
    const valid = readOptions({
      historyCommand: "/my-history",
      recordHistory: false,
      rules: {
        name: "opencode-custom",
        rules: [
          {
            id: "no-asap",
            category: "noise",
            title: "Avoid ASAP",
            weight: 2,
            severity: "info",
            fix: "State priority explicitly.",
            match: { type: "includes", terms: ["asap"] },
          },
        ],
      },
    })
    expect(valid.historyCommand).toBe("my-history")
    expect(valid.recordHistory).toBe(false)
    expect(valid.rulePack?.name).toBe("opencode-custom")

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const invalid = readOptions({ rules: { rules: "nope" } })
    expect(invalid.rulePack).toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
