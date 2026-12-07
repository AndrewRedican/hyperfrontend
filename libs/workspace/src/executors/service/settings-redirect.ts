/**
 * How a build with the `config` option bundles the settings it names: the builder's Rollup worker
 * reads the project's own `service.config.ts` as a module that re-exports the named file, so every
 * source that imports the project's settings, however it spells the import, gets the named ones.
 *
 * @module executors/service/settings-redirect
 */

import type { ServicePlan } from './options-check'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, relative, sep } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { projectConfigFile } from './options-check'

/** The extension a specifier leaves out, as the sources' own imports of the settings do. */
const TS_EXTENSION = '.ts'

/**
 * Writes the module the project's `service.config.ts` is read as: it re-exports the named file, by a specifier relative to the project.
 *
 * @param projectConfig - The project's `service.config.ts`, absolute
 * @param configFile - The file the `config` option names, absolute
 * @returns The module's source
 *
 * @example Settings kept beside the project
 * ```typescript
 * settingsModule('/repo/apps/hello/service.config.ts', '/repo/configs/hello.staging.ts')
 * // => 'export * from "../../configs/hello.staging"\nexport { default } from "../../configs/hello.staging"\n'
 * ```
 */
export function settingsModule(projectConfig: string, configFile: string): string {
  const path = relative(dirname(projectConfig), configFile).split(sep).join(posix.sep)
  // why: an import that ends in .ts is a diagnostic of the compiler unless the configuration allows it, and both resolvers of the bundle try .ts first
  const bare = path.endsWith(TS_EXTENSION) ? path.slice(0, -TS_EXTENSION.length) : path
  const specifier = stringify(bare.startsWith('../') ? bare : `./${bare}`)
  return `export * from ${specifier}\nexport { default } from ${specifier}\n`
}

/**
 * Writes the script the Rollup worker is started with: it hands every read of one file the bytes of another, through each reader of `node:fs`.
 *
 * @param from - The file whose reads are redirected, absolute
 * @param to - The file read in its place, absolute
 * @returns The CommonJS source of the script
 *
 * @example The script a build with the `config` option starts the worker with
 * ```typescript
 * redirectScript('/repo/apps/hello/service.config.ts', '/tmp/hf-service-config-x/service.config.ts')
 * // => "'use strict'\nconst fs = require('node:fs')\n..."
 * ```
 */
export function redirectScript(from: string, to: string): string {
  return [
    "'use strict'",
    "const fs = require('node:fs')",
    "const { syncBuiltinESMExports } = require('node:module')",
    "const { resolve } = require('node:path')",
    `const from = ${stringify(from)}`,
    `const to = ${stringify(to)}`,
    "const redirect = (path) => (typeof path === 'string' && resolve(path) === from ? to : path)",
    'const wrap = (read) => function (path, ...rest) { return read.call(this, redirect(path), ...rest) }',
    'fs.readFile = wrap(fs.readFile)',
    'fs.readFileSync = wrap(fs.readFileSync)',
    'fs.promises.readFile = wrap(fs.promises.readFile)',
    'syncBuiltinESMExports()',
    '',
  ].join('\n')
}

/**
 * Runs the bundle of a service with the settings its plan names: the worker's arguments carry the redirect when the plan names a file other than the project's own, and nothing otherwise.
 *
 * @param plan - The project's directory and the settings it is built with
 * @param run - Bundles the main, given the arguments the worker is to start with
 * @returns What the bundle resolved to
 * @throws {Error} Whatever the bundle failed with; the redirect's files are removed either way
 *
 * @example Bundling with the settings the `config` option names
 * ```typescript
 * await withSettingsRedirect(plan, (execArgv) => bundleMain(mainDescriptor(plan, banner), 'service:hello', execArgv))
 * ```
 */
export async function withSettingsRedirect<Result>(
  plan: Pick<ServicePlan, 'projectRoot' | 'configFile'>,
  run: (execArgv: readonly string[]) => Promise<Result>
): Promise<Result> {
  const projectConfig = projectConfigFile(plan.projectRoot)
  if (plan.configFile === projectConfig) return run([])
  // why: the builder's worker takes a job that is JSON alone, with no plugin of the caller's, so the redirect is installed in its process before it starts
  const directory = mkdtempSync(join(tmpdir(), 'hf-service-config-'))
  try {
    const module = join(directory, 'service.config.ts')
    const script = join(directory, 'redirect.cjs')
    writeFileSync(module, settingsModule(projectConfig, plan.configFile))
    writeFileSync(script, redirectScript(projectConfig, module))
    return await run(['--require', script])
  } finally {
    // why: on Windows an antivirus or indexer can still hold a just-read file, which a short retry absorbs
    rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}
