/**
 * What each changed global configuration file comes to. A file whose content at the base is at
 * hand is judged: `hf.json` by what each task resolves to, `tsconfig.base.json` by the path
 * aliases that differ, the lock file by the packages it installs differently, and the root
 * manifest by whether anything but the packages it asks for differs. A file that is not judged
 * selects every task.
 *
 * @module graph/affected/globals
 */

import type { WorkspaceGraph } from '../build'
import type { WorkspaceFile } from '../inputs'
import type { LockFile } from '../lockfile'
import type { PackageManifest, ProjectRecord } from '../model'
import type { ChangeStatus, Reason } from '../selection'
import type { GLOBAL_CONFIG } from '../store/meta'
import type { BaseTsconfig } from './aliases'
import { join } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { readJson } from '../json'
import { aliasImporters, BASE_TSCONFIG, changedAliases } from './aliases'
import { attributeInstalls, installedDifferently, LOCK_FILE, ROOT_MANIFEST, sameBesidesRequests } from './installs'
import { targetResolution } from './resolution'
import {
  aliasChanged,
  globalConfig,
  installChanged,
  sameAliases,
  sameInstalls,
  sameRequests,
  sameResolution,
  unattributedInstall,
} from './rules'

/** The workspace file, whose change is judged task by task when its previous content is at hand. */
const WORKSPACE_FILE = 'hf.json'

/** One of the global configuration files. */
type GlobalFile = (typeof GLOBAL_CONFIG)[number]

/** The global configuration files as they stood at the base of a change, each of which lets a change to the file be judged. */
export interface BaseContents {
  /** The `hf.json` at the base of the change, which lets a change to it select only the tasks that resolve differently afterwards. */
  readonly previousWorkspace?: WorkspaceFile
  /** The `tsconfig.base.json` at the base of the change, which lets a change to its path aliases alone select only the tasks reading a file that imports through an alias that differs. */
  readonly previousBaseTsconfig?: BaseTsconfig
  /** The root `package-lock.json` at the base of the change, which lets a change to it select only the tasks that load a package installed differently. */
  readonly previousLock?: LockFile
  /** The root `package.json` at the base of the change, which lets a change to the packages it asks for alone select only the tasks of the root project and those naming the file as an input. */
  readonly previousManifest?: PackageManifest
}

/** One changed global configuration file. */
export interface GlobalChange {
  /** The file. */
  readonly path: string
  /** What happened to it. */
  readonly status: ChangeStatus
}

/** A file whose readers a judged configuration file selects. */
export interface Reader {
  /** The project whose every task the configuration file selects with them, or null. */
  readonly owner: string | null
  /** The project whose users the configuration file selects with them, or null. */
  readonly users: string | null
  /** The reason the configuration file selects a task. */
  readonly reason: (task: string) => Reason
}

/** What a changed global configuration file comes to. */
export interface Judgement {
  /** The reason the file selects a task whatever the task reads, or null where what the task reads decides. */
  readonly whole: (project: ProjectRecord, target: string, task: string) => Reason | null
  /** The files whose readers the file selects, sorted. */
  readonly readers: ReadonlyMap<string, Reader>
  /** Whether the file is a manifest differing only in the packages it asks for, which the lock file answers, so its project is to the tasks depending on it what it was. */
  readonly answered: boolean
  /** The reason the file leaves a task out. */
  readonly skip: (task: string) => Reason
}

/** A judged file's content at the base and at the head. */
type Edit<Content> = readonly [previous: Content, current: Content]

/** The reason each judged file leaves a task out. */
const SKIPS: Readonly<Record<GlobalFile, (file: string, task: string) => Reason>> = /*#__PURE__*/ freeze({
  'hf.json': sameResolution,
  'tsconfig.base.json': sameAliases,
  'package-lock.json': sameInstalls,
  'package.json': sameRequests,
})

/** No file: what a configuration file judged without readers selects the readers of. */
const NO_READERS: ReadonlyMap<string, Reader> = /*#__PURE__*/ createMap()

/**
 * Leaves a task to what it reads.
 *
 * @returns Null, the answer of a file that selects no task whole
 */
function byReading(): null {
  return null
}

/**
 * A judgement.
 *
 * @param path - The configuration file
 * @param whole - The reason it selects a task whatever the task reads, or null
 * @param readers - The files whose readers it selects
 * @returns The judgement, skipping a task by the rule of the file
 */
function judgement(path: GlobalFile, whole: Judgement['whole'], readers: ReadonlyMap<string, Reader> = NO_READERS): Judgement {
  return { whole, readers, answered: false, skip: (task) => SKIPS[path](path, task) }
}

/**
 * What a changed `hf.json` comes to: every task that resolves differently.
 *
 * @param graph - The graph at the head of the change
 * @param previous - The file at the base, when it was handed over
 * @returns The judgement, or null when the file selects every task
 */
function resolutionJudgement(graph: WorkspaceGraph, previous: WorkspaceFile | undefined): Judgement | null {
  if (previous === undefined) return null
  // why: the file is read afresh rather than through the per-root memo, which may hold the content of another checkout of the same root
  const current = readJson<WorkspaceFile>(join(graph.root, WORKSPACE_FILE)) ?? {}
  return judgement(WORKSPACE_FILE, (project, target, task) =>
    targetResolution(previous, project, target) === targetResolution(current, project, target) ? null : globalConfig(WORKSPACE_FILE, task)
  )
}

/**
 * What an edited `tsconfig.base.json` comes to: the readers of the files importing through an
 * alias that differs.
 *
 * @param graph - The graph at the head of the change
 * @param edit - The file at the base and at the head, when both are at hand
 * @returns The judgement, or null when the file selects every task
 */
function aliasJudgement(graph: WorkspaceGraph, edit: Edit<BaseTsconfig> | null): Judgement | null {
  const aliases = edit === null ? null : changedAliases(...edit)
  if (aliases === null) return null
  return judgement(
    BASE_TSCONFIG,
    byReading,
    createMap(
      [...aliasImporters(graph, aliases)].map(([path, { alias, specifier }]) => [
        path,
        { owner: null, users: null, reason: (task) => aliasChanged(BASE_TSCONFIG, task, alias, path, specifier) },
      ])
    )
  )
}

/**
 * What an edited lock file comes to: every task when a package installed differently answers to
 * no file, and otherwise the readers of the files that load one, with every task of a project
 * whose manifest declares one, and the users of a project that loads one holding code that runs.
 *
 * @param graph - The graph at the head of the change
 * @param locks - The lock file at the base and at the head, when both are at hand
 * @param previousManifest - The root manifest at the base, when the change touched it
 * @returns The judgement, or null when the file selects every task
 */
function installJudgement(
  graph: WorkspaceGraph,
  locks: Edit<LockFile> | null,
  previousManifest: PackageManifest | undefined
): Judgement | null {
  if (locks === null) return null
  const installs = installedDifferently(...locks)
  if (installs === null) return null
  const { unattributed, loads } = attributeInstalls(graph, installs, {
    locks,
    manifests: [previousManifest, readJson<PackageManifest>(join(graph.root, ROOT_MANIFEST))],
  })
  return judgement(
    LOCK_FILE,
    (_project, _target, task) => (unattributed === null ? null : unattributedInstall(LOCK_FILE, task, unattributed.name, unattributed.why)),
    createMap(
      [...loads].map(([path, { name, written, project, declared, runs }]) => {
        const users = runs ? project : null
        return [
          path,
          {
            owner: declared ? project : users,
            users,
            reason: (task) => installChanged(LOCK_FILE, task, { name, loader: path, written, declared, users }),
          },
        ]
      })
    )
  )
}

/**
 * What an edited root manifest comes to: no task beyond those of the root project and those naming
 * the file as an input, where only the packages it asks for differ, since what is installed for a
 * task is judged through the lock file.
 *
 * @param edit - The manifest at the base and at the head, when both are at hand
 * @returns The judgement, or null when the file selects every task
 */
function requestJudgement(edit: Edit<PackageManifest> | null): Judgement | null {
  return edit !== null && sameBesidesRequests(...edit) ? { ...judgement(ROOT_MANIFEST, byReading), answered: true } : null
}

/**
 * What each changed global configuration file comes to for the tasks.
 *
 * @param graph - The graph at the head of the change
 * @param changes - The changed global configuration files
 * @param base - The files as they stood at the base, where they were handed over
 * @returns The judgement of each changed file, by path
 *
 * @example A lock file that installs one package differently selects the readers of its importers
 * ```typescript
 * const changes = [{ path: 'package-lock.json', status: 'modified' }] as const
 * const judged = judgeGlobals(graph, changes, { previousLock }).get('package-lock.json')!
 * judged.whole(project, 'test', 'lib-view:test') // => null, what the task reads decides
 * [...judged.readers.keys()] // => ['libs/view/src/index.ts'], the file importing the package
 * ```
 *
 * @example Without its content at the base a file selects every task
 * ```typescript
 * judgeGlobals(graph, changes, {}).get('package-lock.json')!.whole(project, 'test', 'lib-view:test')?.rule // => 'global-config'
 * ```
 */
export function judgeGlobals(graph: WorkspaceGraph, changes: readonly GlobalChange[], base: BaseContents): Map<string, Judgement> {
  // why: only an edit is compared; a file added, deleted or unreadable at the head selects everything, as any global configuration does
  const edited = <Content>(path: string, previous: Content | undefined): Edit<Content> | null => {
    if (previous === undefined || !changes.some((change) => change.path === path && change.status === 'modified')) return null
    const current = readJson<Content>(join(graph.root, path))
    return current === null ? null : [previous, current]
  }
  const judged: Readonly<Record<GlobalFile, () => Judgement | null>> = {
    'hf.json': () => resolutionJudgement(graph, base.previousWorkspace),
    'tsconfig.base.json': () => aliasJudgement(graph, edited(BASE_TSCONFIG, base.previousBaseTsconfig)),
    'package-lock.json': () => installJudgement(graph, edited(LOCK_FILE, base.previousLock), base.previousManifest),
    'package.json': () => requestJudgement(edited(ROOT_MANIFEST, base.previousManifest)),
  }
  return createMap(
    [...createSet(changes.map((change) => change.path as GlobalFile))].map((path) => [
      path,
      judged[path]() ?? judgement(path, (_project, _target, task) => globalConfig(path, task)),
    ])
  )
}
