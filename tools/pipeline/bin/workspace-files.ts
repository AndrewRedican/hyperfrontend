/**
 * The files of the workspace the pipeline's command line reads and writes: a path the command line
 * names, resolved under the workspace root unless it is absolute, and JSON read and written there.
 *
 * @module bin/workspace-files
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** The files of the workspace, by the paths the command line names. */
export interface WorkspaceFiles {
  /** A path as the command line names it, absolute: as given when absolute, else under the workspace root. */
  resolvePath(path: string): string
  /** Reads a text file, or answers null where it is absent. */
  readText(path: string): string | null
  /** Writes a JSON file, creating its directory. */
  writeJson(path: string, value: unknown): void
  /** Reads a JSON file. */
  readJsonFile<Value>(path: string): Value
  /** Reads a JSON file, or answers null where it is absent. */
  readJsonIfPresent<Value>(path: string): Value | null
}

/**
 * The files of a workspace.
 *
 * @param root - The workspace's root directory, absolute
 * @returns What reads and writes them by the paths the command line names
 *
 * @example
 * ```typescript
 * const files = workspaceFiles('/repo')
 * files.writeJson('.hf/pipeline/plan.json', plan)
 * files.readJsonIfPresent<Plan>('.hf/pipeline/plan.json') // => the plan
 * ```
 */
export function workspaceFiles(root: string): WorkspaceFiles {
  const resolvePath = (path: string): string => (isAbsolute(path) ? path : join(root, path))
  const readJsonFile = <Value>(path: string): Value => parse(readFileSync(resolvePath(path), 'utf8')) as Value
  return {
    resolvePath,
    readText: (path) => (existsSync(resolvePath(path)) ? readFileSync(resolvePath(path), 'utf8') : null),
    writeJson: (path, value) => {
      mkdirSync(dirname(resolvePath(path)), { recursive: true })
      writeFileSync(resolvePath(path), `${stringify(value, null, 2)}\n`)
    },
    readJsonFile,
    readJsonIfPresent: <Value>(path: string): Value | null => (existsSync(resolvePath(path)) ? readJsonFile<Value>(path) : null),
  }
}
