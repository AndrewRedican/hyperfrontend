/**
 * What the executors ask of the workspace a task runs in: where one of its packages lives as
 * that workspace resolves it, and where a project's build writes. Nothing here shapes what a
 * build emits; the build's own view of the workspace lives beside the build executor.
 *
 * @module executors/shared/workspace
 */

import type { LinkedSources, OverrideReading } from '../../hooks/index'
import type { ProjectConfiguration } from '../../runner/contract'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The target whose output a package is packed, tested and published from. */
export const BUILD_TARGET = 'build'

/** The entry of this package that resolves a workspace's sources, a clone's overrides among them. */
export const HOOKS_ENTRY = '@hyperfrontend/workspace/hooks'

/** What the hooks entry exports that the executors read. */
interface HooksEntry {
  /** Reads the source overrides of a workspace. */
  readonly readOverrides: (root: string, env: Readonly<Record<string, string | undefined>>) => OverrideReading
}

/** The sources the clone of a workspace overrides, with the hook that resolves them. */
export interface Overrides {
  /** The file of the hooks entry, as the workspace resolves it. */
  readonly hook: string
  /** The sources taken from outside the workspace, by root. */
  readonly linked: readonly LinkedSources[]
}

// why: the CommonJS build of this module has no import.meta.dirname, and the ES module, which the specs load, has no __dirname
/* node:coverage ignore next 1 */
const MODULE_DIRECTORY = /*#__PURE__*/ (() => (typeof __dirname === 'string' ? __dirname : import.meta.dirname))()

/**
 * The file a module specifier names, resolved from the engine's own installation: a dependency
 * this package declares is found wherever npm placed it, nested beside the package or hoisted
 * above it, before anything the workspace installs for itself.
 *
 * @param specifier - The module, such as `typescript/bin/tsc`
 * @param from - The directory the lookup climbs from; this module's own when omitted
 * @returns The file, or null when nothing above the directory resolves the module
 *
 * @example The compiler the engine depends on, whatever TypeScript the workspace installed
 * ```typescript
 * resolveFromEngine('typescript/bin/tsc')
 * // => '/repo/node_modules/@hyperfrontend/workspace/node_modules/typescript/bin/tsc' when the workspace's own TypeScript is another major
 * // => '/repo/node_modules/typescript/bin/tsc' when npm hoisted one TypeScript for both
 * ```
 */
export function resolveFromEngine(specifier: string, from: string = MODULE_DIRECTORY): string | null {
  try {
    return createRequire(join(from, 'package.json')).resolve(specifier)
  } catch {
    return null
  }
}

/**
 * The file a module specifier names, resolved from the workspace root the way any module of the
 * workspace resolves it: through the workspace's path aliases where the process installed them,
 * else from the workspace's `node_modules`.
 *
 * @param root - The workspace root, absolute
 * @param specifier - The module, such as `@scope/package/entry`
 * @returns The file, or null when the workspace cannot resolve the module
 *
 * @example A tool the workspace installs, run on the current Node.js
 * ```typescript
 * import { execFileSync } from 'node:child_process'
 *
 * const tsc = resolveFromWorkspace(context.root, 'typescript/bin/tsc')
 * // => '/repo/node_modules/typescript/bin/tsc', or null when the workspace has no TypeScript
 * if (tsc !== null) execFileSync(process.execPath, [tsc, '--noEmit', '-p', 'libs/core/tsconfig.lib.json'], { cwd: context.root, stdio: 'inherit' })
 * ```
 */
export function resolveFromWorkspace(root: string, specifier: string): string | null {
  try {
    return createRequire(join(root, 'package.json')).resolve(specifier)
  } catch {
    return null
  }
}

/**
 * The sources the clone of a workspace overrides, read through the hooks entry the workspace
 * resolves, so that an executor answers as the hook of its process resolves when code runs.
 *
 * @param root - The workspace root, absolute
 * @param env - The environment, which says whether the process runs in continuous integration; the process's when omitted
 * @param locate - Finds the hooks entry from the workspace root; the workspace's own resolution when omitted
 * @returns The linked sources with the hook's file, or null when the clone overrides nothing or the workspace resolves no hooks entry
 *
 * @example An executor that tells its child processes to load overridden sources
 * ```typescript
 * const overrides = await overridesOf(context.root)
 * const preload = overrides === null ? [] : ['--import', pathToFileURL(overrides.hook).href]
 * // => [] in continuous integration and in a clone without hf.local.json
 * ```
 */
export async function overridesOf(
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  locate: (root: string, specifier: string) => string | null = resolveFromWorkspace
): Promise<Overrides | null> {
  const hook = locate(root, HOOKS_ENTRY)
  if (hook === null) return null
  // why: the entry is loaded from where the workspace resolves it, never bundled into an executor, so no executor's bundle carries a copy of the hook
  const { readOverrides } = (await import(/* hf-graph: opaque */ pathToFileURL(hook).href)) as HooksEntry
  const { linked } = readOverrides(root, env)
  return linked.length === 0 ? null : { hook, linked }
}

/**
 * Where a project's build writes: the `outputPath` its `build` target runs with, else
 * `dist/<project root>`.
 *
 * @param root - The workspace root, absolute
 * @param project - The project's configuration, its targets resolved
 * @returns The output directory, absolute
 *
 * @example The directory the build of a project wrote
 * ```typescript
 * buildOutputOf(context.root, context.projects['lib-core'])
 * // => '/repo/dist/libs/core' by default
 * // => '/repo/dist/packages/core' when the build target's options set outputPath: 'dist/packages/core'
 * ```
 */
export function buildOutputOf(root: string, project: ProjectConfiguration): string {
  const configured = project.targets?.[BUILD_TARGET]?.options?.['outputPath']
  return join(root, typeof configured === 'string' ? configured : join('dist', project.root))
}
