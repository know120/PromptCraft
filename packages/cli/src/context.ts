import { readFile, stat } from "node:fs/promises"
import { isAbsolute, relative, resolve } from "node:path"
import { extractFeatures, type ContextFile, type PromptContext } from "@promptcraft/core"

const DEFAULT_MAX_FILE_BYTES = 64 * 1024

export interface LoadRepoContextOptions {
  /** Repository root directory used to verify referenced file paths. */
  repoRoot?: string
  /** Explicit file paths attached to the review (relative to repoRoot or cwd). */
  files?: readonly string[]
  /** Maximum bytes read per attached file. Defaults to 64 KB. */
  maxFileBytes?: number
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}

async function fileExists(path: string): Promise<boolean> {
  try {
    const info = await stat(path)
    return info.isFile()
  } catch {
    return false
  }
}

async function readSnippet(path: string, maxBytes: number): Promise<string | undefined> {
  try {
    const content = await readFile(path, "utf8")
    return content.length <= maxBytes ? content : content.slice(0, maxBytes)
  } catch {
    return undefined
  }
}

/**
 * Load optional repository context for a prompt: reads explicitly attached
 * files and checks whether file paths referenced in the prompt exist inside
 * `repoRoot`.
 */
export async function loadRepoContext(
  prompt: string,
  options: LoadRepoContextOptions = {},
): Promise<PromptContext | undefined> {
  const attachedPaths = options.files ?? []
  if (!options.repoRoot && attachedPaths.length === 0) return undefined

  const baseDir = resolve(options.repoRoot ?? process.cwd())
  const maxBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES
  const files: ContextFile[] = []
  const existingPaths: string[] = []
  const seen = new Set<string>()

  for (const inputPath of attachedPaths) {
    const trimmed = inputPath.trim()
    if (!trimmed) continue
    const absolute = isAbsolute(trimmed) ? resolve(trimmed) : resolve(baseDir, trimmed)
    const exists = await fileExists(absolute)
    const displayPath = options.repoRoot && isInsideRoot(baseDir, absolute)
      ? relative(baseDir, absolute).replace(/\\/g, "/")
      : trimmed.replace(/\\/g, "/")
    seen.add(displayPath.toLowerCase())
    if (exists) {
      existingPaths.push(displayPath)
      const content = await readSnippet(absolute, maxBytes)
      files.push({ path: displayPath, exists: true, ...(content !== undefined ? { content } : {}) })
    } else {
      files.push({ path: displayPath, exists: false })
    }
  }

  if (options.repoRoot) {
    const features = extractFeatures(prompt)
    for (const refPath of features.filePaths) {
      const normalized = refPath.replace(/\\/g, "/").replace(/^\.\//, "")
      if (seen.has(normalized.toLowerCase())) continue
      const absolute = resolve(baseDir, normalized)
      if (!isInsideRoot(baseDir, absolute)) {
        files.push({ path: normalized, exists: false })
        continue
      }
      const exists = await fileExists(absolute)
      if (exists) {
        existingPaths.push(normalized)
        const content = await readSnippet(absolute, maxBytes)
        files.push({ path: normalized, exists: true, ...(content !== undefined ? { content } : {}) })
      } else {
        files.push({ path: normalized, exists: false })
      }
    }
  }

  return {
    ...(options.repoRoot ? { repoRoot: baseDir } : {}),
    files,
    existingPaths,
  }
}
