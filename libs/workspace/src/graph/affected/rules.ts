/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * The reasons an affected decision is written with: one constructor per rule of the closed set,
 * each producing the sentence a reader sees, and the classification of the files whose change is
 * configuration rather than source.
 *
 * @module graph/affected/rules
 */

import type { ProjectRecord } from '../model'
import type { Reason, ReasonRule } from '../selection'
import { posix } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { ReasonRule as Rules } from '../selection'
import { GLOBAL_CONFIG } from '../store/meta'

/** What kind of configuration a changed file is. */
export const ConfigurationKind = /*#__PURE__*/ freeze({
  /** The project's `package.json`. */
  Manifest: 'manifest',
  /** The project's `project.json`, a tsconfig, or its test or lint configuration. */
  Configuration: 'configuration',
} as const)

/** One of the configuration kinds. */
export type ConfigurationKind = (typeof ConfigurationKind)[keyof typeof ConfigurationKind]

/** The basenames of a project's own configuration files. */
const CONFIGURATION_FILES = /*#__PURE__*/ freeze(['project.json', 'test.config.ts', 'lint.config.ts'] as const)

/**
 * Whether a file is one whose change invalidates the whole workspace.
 *
 * @param path - The path, workspace-relative
 * @returns True for `hf.json`, the root manifest, the lock file and the base tsconfig
 *
 * @example Only the root's own files count
 * ```typescript
 * isGlobalConfig('package-lock.json') // => true
 * isGlobalConfig('libs/features/package.json') // => false
 * ```
 */
export function isGlobalConfig(path: string): boolean {
  return (GLOBAL_CONFIG as readonly string[]).includes(path)
}

/**
 * What kind of configuration of its project a file is, if any.
 *
 * @param path - The path, workspace-relative
 * @param project - The project owning it
 * @returns The kind, or null for a source, asset or documentation file
 *
 * @example Configuration sits at the project root; a nested tsconfig is a source like any other
 * ```typescript
 * const project = graph.projects.get('lib-features')! // root 'libs/features'
 * configurationKind('libs/features/package.json', project) // => 'manifest'
 * configurationKind('libs/features/tsconfig.lib.json', project) // => 'configuration'
 * configurationKind('libs/features/lint.config.ts', project) // => 'configuration'
 * configurationKind('libs/features/e2e/tsconfig.json', project) // => null
 * configurationKind('libs/features/src/index.ts', project) // => null
 * ```
 */
export function configurationKind(path: string, project: ProjectRecord): ConfigurationKind | null {
  const relative = project.root === '.' ? path : path.slice(project.root.length + 1)
  if (relative.includes(posix.sep)) return null
  if (relative === 'package.json') return ConfigurationKind.Manifest
  if ((CONFIGURATION_FILES as readonly string[]).includes(relative) || (relative.startsWith('tsconfig') && relative.endsWith('.json')))
    return ConfigurationKind.Configuration
  return null
}

/**
 * A reason.
 *
 * @param rule - The rule that fired
 * @param file - The changed file the reason starts from, or null
 * @param path - The ids followed from the task's files to the changed file
 * @param message - One sentence for a reader
 * @returns The reason record
 */
export function reason(rule: ReasonRule, file: string | null, path: readonly string[], message: string): Reason {
  return { rule, file, path, message }
}

/**
 * The reason a changed global configuration file selects every task.
 *
 * @param file - The changed configuration file
 * @param task - The task selected
 * @returns The reason
 */
export function globalConfig(file: string, task: string): Reason {
  return reason(Rules.GlobalConfig, file, [], `${file} changed, which invalidates every task; ${task} runs`)
}

/**
 * The reason a changed `hf.json` leaves a task out: the task resolves as it did before the change.
 *
 * @param file - The changed configuration file
 * @param task - The task left out
 * @returns The reason
 */
export function sameResolution(file: string, task: string): Reason {
  return reason(
    Rules.SameResolution,
    file,
    [],
    `${file} changed, but ${task} resolves as before: the same executor, inputs and dependencies`
  )
}

/**
 * The reason a change to the path aliases selects a task: the task reads a file importing
 * through an alias that changed.
 *
 * @param file - The changed base tsconfig
 * @param task - The task selected
 * @param alias - The alias that changed
 * @param importer - The file the task reads
 * @param specifier - What the file imports
 * @returns The reason
 */
export function aliasChanged(file: string, task: string, alias: string, importer: string, specifier: string): Reason {
  return reason(
    Rules.AliasChanged,
    file,
    [`file:${importer}`],
    `${file} changed the alias ${alias}; ${task} reads ${importer}, which imports ${specifier}`
  )
}

/**
 * The reason a change to the path aliases leaves a task out: no file the task reads imports
 * through an alias that changed.
 *
 * @param file - The changed base tsconfig
 * @param task - The task left out
 * @returns The reason
 */
export function sameAliases(file: string, task: string): Reason {
  return reason(
    Rules.SameAliases,
    file,
    [],
    `${file} changed only in its path aliases, and no file ${task} reads imports through one that differs`
  )
}

/** The load of a package installed differently that a task answers to. */
export interface InstallLoad {
  /** The package installed differently. */
  readonly name: string
  /** The file that loads it. */
  readonly loader: string
  /** What the file writes: the specifier it imports, or the manifest key declaring the package. */
  readonly written: string
  /** Whether the file is a manifest declaring the package, as against a file importing it. */
  readonly declared: boolean
  /** The project whose users the load selects, or null where it selects the readers of the file alone. */
  readonly users: string | null
}

/**
 * The reason a change to the lock file selects a task: the task reads a file that loads a package
 * installed differently, or uses the project of one.
 *
 * @param file - The changed lock file
 * @param task - The task selected
 * @param load - The package, the file that loads it and how the task answers to it
 * @returns The reason
 */
export function installChanged(file: string, task: string, load: InstallLoad): Reason {
  const loads = `${load.declared ? 'declares' : 'imports'} ${load.written}`
  return reason(
    Rules.InstallChanged,
    file,
    [`file:${load.loader}`],
    `${file} installs ${load.name} differently; ${task} ${load.users === null ? `reads ${load.loader}, which` : `uses ${load.users}, where ${load.loader}`} ${loads}`
  )
}

/**
 * The reason a change to the lock file selects every task: a package is installed differently
 * that no file answers for.
 *
 * @param file - The changed lock file
 * @param task - The task selected
 * @param name - The package installed differently
 * @param why - Why any task may load the package
 * @returns The reason
 */
export function unattributedInstall(file: string, task: string, name: string, why: string): Reason {
  return reason(Rules.GlobalConfig, file, [], `${file} installs ${name} differently, and ${why}; ${task} runs`)
}

/**
 * The reason a change to the lock file leaves a task out: no file the task reads loads a package
 * installed differently.
 *
 * @param file - The changed lock file
 * @param task - The task left out
 * @returns The reason
 */
export function sameInstalls(file: string, task: string): Reason {
  return reason(
    Rules.SameInstalls,
    file,
    [],
    `${file} changed, but installs the same packages for every file ${task} reads and every project it uses`
  )
}

/**
 * The reason a change to the packages the root manifest asks for leaves a task out: what is
 * installed for the task is what the lock file says.
 *
 * @param file - The changed root manifest
 * @param task - The task left out
 * @returns The reason
 */
export function sameRequests(file: string, task: string): Reason {
  return reason(
    Rules.SameInstalls,
    file,
    [],
    `${file} changed only in the packages it asks for, which the lock file answers; ${task} does not read it`
  )
}

/**
 * The reason a task's own input changed.
 *
 * @param file - The changed file the task lists among its inputs
 * @param task - The task it is an input of
 * @param evidence - What named the file as an input
 * @returns The reason
 */
export function changedInput(file: string, task: string, evidence: string): Reason {
  return reason(Rules.ChangedInput, file, [], `${file} is an input of ${task} (${evidence})`)
}

/**
 * The reason a changed file of another project reached a task.
 *
 * @param rule - The rule under which it was reached
 * @param file - The changed file
 * @param task - The task whose closure holds the file
 * @param path - The ids followed
 * @param detail - What the rule rests on, appended to the sentence
 * @returns The reason
 */
export function reached(rule: ReasonRule, file: string, task: string, path: readonly string[], detail: string): Reason {
  return reason(rule, file, path, `${file} reaches ${task}: ${detail}`)
}

/**
 * The reason a task runs because a task it depends on runs.
 *
 * @param task - The task that runs after another
 * @param dependency - The task depended on, as `project:target`
 * @returns The reason
 */
export function dependentTask(task: string, dependency: string): Reason {
  return reason(Rules.DependentTask, null, [`task:${dependency}`], `${task} runs after ${dependency}, which is selected`)
}

/**
 * The reason a task was not selected for a changed file.
 *
 * @param rule - Which rule says the skip is safe
 * @param file - The changed file
 * @param task - The task left out
 * @param detail - Why the file does not reach the task
 * @returns The reason
 */
export function skipped(rule: ReasonRule, file: string, task: string, detail: string): Reason {
  return reason(rule, file, [], `${file} does not reach ${task}: ${detail}`)
}

/**
 * The record of a fallback that fired.
 *
 * @param rule - The fallback rule that fired
 * @param file - The file that drew the edge
 * @param path - The edge as `source → target`
 * @param detail - What happened
 * @returns The reason
 */
export function fallback(rule: ReasonRule, file: string, path: readonly string[], detail: string): Reason {
  return reason(rule, file, path, detail)
}
