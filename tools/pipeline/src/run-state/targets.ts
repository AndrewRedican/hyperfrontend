/**
 * A project's target as the task engine resolves it: the executor and options its `project.json`
 * gives, over the defaults `hf.json` gives the target where those defaults apply. The graph a plan
 * is made from keeps neither, so the pipeline reads the two files of the commit it runs.
 *
 * @module run-state/targets
 */

import { posix } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** What a target runs with. */
export interface TargetSettings {
  /** The executor, `<package>:<name>`, or null where neither file names one. */
  readonly executor: string | null
  /** The options, the project's over the defaults'. */
  readonly options: Readonly<Record<string, unknown>>
}

/** A target as either file writes it. */
interface TargetRecord {
  /** The executor, where the file names one. */
  readonly executor?: string
  /** The options, where the file gives any. */
  readonly options?: Readonly<Record<string, unknown>>
}

/**
 * Reads a JSON file's targets map.
 *
 * @param text - The file's text, or null where it is absent
 * @param member - The member holding the targets: `targets` of a project, `targetDefaults` of the workspace
 * @returns The targets, none where the file or the member is absent
 */
function targetsIn(text: string | null, member: string): Readonly<Record<string, TargetRecord>> {
  if (text === null) return {}
  return ((parse(text) as Record<string, unknown>)[member] as Record<string, TargetRecord> | undefined) ?? {}
}

/**
 * The executor and options a project's target runs with.
 *
 * @param read - Reads a workspace-relative file, or answers null where it is absent
 * @param projectRoot - The project's root, workspace-relative and POSIX
 * @param target - The target's name
 * @returns The settings; the defaults apply only where the project names no other executor
 */
export function targetSettingsOf(read: (path: string) => string | null, projectRoot: string, target: string): TargetSettings {
  const own = targetsIn(read(posix.join(projectRoot, 'project.json')), 'targets')[target] ?? {}
  const defaults = targetsIn(read('hf.json'), 'targetDefaults')[target] ?? {}
  const applies = own.executor === undefined || own.executor === defaults.executor
  const executor = own.executor ?? defaults.executor ?? null
  return { executor, options: applies ? { ...defaults.options, ...own.options } : { ...own.options } }
}
