import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: {
      "@promptcraft/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@promptcraft/codex": fileURLToPath(new URL("./packages/codex/src/index.ts", import.meta.url)),
      "@promptcraft/cli/config": fileURLToPath(new URL("./packages/cli/src/config.ts", import.meta.url)),
      "@promptcraft/cli/context": fileURLToPath(new URL("./packages/cli/src/context.ts", import.meta.url)),
      "@promptcraft/cli/history": fileURLToPath(new URL("./packages/cli/src/history.ts", import.meta.url)),
      "@promptcraft/cli": fileURLToPath(new URL("./packages/cli/src/index.ts", import.meta.url)),
      "@promptcraft/mcp": fileURLToPath(new URL("./packages/mcp/src/index.ts", import.meta.url)),
    },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    environment: "node",
  },
})
