/**
 * The commands a plan task runs: a target of a project through the workspace's own command line,
 * which runs that one task and none of the tasks it needs (the plan lists those as tasks of their
 * own), and the pipeline's own tasks: the floor probe and the consumer smoke through the Node.js
 * release they are meant for, the size analysis of a library's package, the Railway provision of the workspace and the Railway
 * deploy of a demo or a service.
 *
 * @module pipeline/commands
 */

import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { HOST_LAYOUT } from '../host/layout'

/** The targets the pipeline runs itself rather than as a target of a project. */
export const PipelineTarget = freeze({
  /** Loads every entry of a built package on the floor release it declares. */
  Probe: 'probe',
  /** Drives the packed package from a consumer on the floor release. */
  SmokeFloor: 'smoke-floor',
  /** Drives the packed package from a consumer on the newest release of the floor's major. */
  SmokeMajor: 'smoke-major',
  /** Measures a library's package: the tarball npm holds on a main run, the packed build on a pull request. */
  Size: 'size',
  /** Applies the Railway configuration the workspace declares to the production environment. */
  Provision: 'provision',
  /** Deploys the commit to the Railway service a demo or a service declares. */
  Deploy: 'deploy',
} as const)

/** One of the pipeline's own targets. */
export type PipelineTarget = (typeof PipelineTarget)[keyof typeof PipelineTarget]

/** The module hook that resolves the workspace's TypeScript sources and path aliases, workspace-relative. */
export const ALIAS_HOOK = './libs/workspace/src/hooks/index.ts'

/** The workspace's own command line, workspace-relative. */
export const HF_ENTRY = 'libs/workspace/bin/hf.mjs'

/** The source that command line starts, workspace-relative: a file of the project that implements hf, where the launcher beside it is a project of its own. */
export const HF_SOURCE = 'libs/workspace/src/bin/hf.ts'

/** The floor probe, workspace-relative. */
export const PROBE_SCRIPT = 'tools/pipeline/scripts/probe-node-floor.mjs'

/** The consumer smoke an e2e project may ship, relative to the project root. */
export const SMOKE_SCRIPT = 'scripts/consumer-smoke.mjs'

/** The size task, workspace-relative. */
export const SIZE_SCRIPT = 'tools/pipeline/bin/size.ts'

/** The Railway deploy, workspace-relative. */
export const DEPLOY_SCRIPT = 'tools/pipeline/scripts/railway-deploy.mjs'

/** The Railway provision, workspace-relative. */
export const PROVISION_SCRIPT = 'tools/pipeline/scripts/railway-provision.mjs'

/** The Railway configuration the provision applies, workspace-relative. */
export const RAILWAY_CONFIG = '.railway/railway.ts'

/** The files that define the environment jobs, whose own steps run outside any task, workspace-relative; one ending in a slash is a directory. */
export const ENVIRONMENT_JOB_FILES: readonly string[] = HOST_LAYOUT.definitionFiles.everyLeg

/** The position of each target inside a chain, prerequisites first. */
const TARGET_RANK: Readonly<Record<string, number>> = freeze({
  install: 0,
  typecheck: 1,
  lint: 2,
  test: 3,
  build: 4,
  e2e: 5,
  [PipelineTarget.Probe]: 6,
  [PipelineTarget.SmokeFloor]: 7,
  [PipelineTarget.SmokeMajor]: 8,
  publish: 9,
  [PipelineTarget.Size]: 10,
  [PipelineTarget.Provision]: 11,
  [PipelineTarget.Deploy]: 12,
})

/** How long a task of each target may run, in minutes: well over the longest such task any environment has run. */
const TARGET_LIMIT_MINUTES: Readonly<Record<string, number>> = freeze({
  test: 20,
  e2e: 45,
  build: 75,
  [PipelineTarget.Size]: 30,
  [PipelineTarget.Deploy]: 40,
  publish: 15,
})

/** How long a task of any other target may run, in minutes. */
const DEFAULT_LIMIT_MINUTES = 10

/**
 * The command running one target of a project on the workspace's Node.js, alone: nothing it
 * depends on runs first.
 *
 * @param id - `<project>:<target>`
 * @returns The argument vector
 */
export function taskCommand(id: string): string[] {
  return ['node', '--import', ALIAS_HOOK, HF_ENTRY, 'run', id]
}

/**
 * The command running a script on a Node.js release: the workspace's own when none is named,
 * else the named release fetched by npx.
 *
 * @param version - The release, such as `18.0.0` or `24`, or null for the workspace's Node.js
 * @param script - The script, workspace-relative
 * @returns The argument vector
 */
export function nodeCommand(version: string | null, script: string): string[] {
  return version === null ? ['node', script] : ['npx', '-y', '-p', `node@${version}`, 'node', script]
}

/**
 * The lowest Node.js release a package declares it loads on.
 *
 * @param range - The `engines.node` range, such as `>=22.18.0`
 * @returns The floor as `major.minor.patch`, or null when the package declares none
 */
export function declaredFloor(range: string | undefined): string | null {
  const trimmed = (range ?? '').trim()
  if (!trimmed.startsWith('>=')) return null
  const parts = trimmed.slice(2).trim().split('.')
  if (parts.length > 3 || parts.some((part) => part === '' || [...part].some((char) => char < '0' || char > '9'))) return null
  return `${parts[0]}.${parts[1] ?? '0'}.${parts[2] ?? '0'}`
}

/**
 * The major release of a floor.
 *
 * @param floor - A floor from `declaredFloor`
 * @returns The major, such as `24`
 */
export function majorOf(floor: string): string {
  return floor.slice(0, floor.indexOf('.'))
}

/**
 * The position of a target inside a chain.
 *
 * @param target - A target name
 * @returns Lower for a prerequisite; targets the pipeline does not order come last
 */
export function targetRank(target: string): number {
  return TARGET_RANK[target] ?? 13
}

/**
 * How long a task of a target may run before the pipeline ends it as a failure.
 *
 * @param target - A target name
 * @returns The limit in milliseconds; a target the pipeline names no limit for gets ten minutes
 */
export function timeLimitMs(target: string): number {
  return (TARGET_LIMIT_MINUTES[target] ?? DEFAULT_LIMIT_MINUTES) * 60 * 1000
}
