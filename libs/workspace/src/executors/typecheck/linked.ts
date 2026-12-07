/**
 * The type check of a project whose clone overrides sources: the compiler in this process, with
 * each import resolved the way the resolution hook resolves it when the code runs. A package the
 * clone overrides is read from its sources wherever the workspace imports it, and a file of those
 * sources resolves its own imports through the aliases of the root it lives in, so nothing else
 * the workspace installs changes meaning.
 *
 * @module executors/typecheck/linked
 */

import type * as TypeScript from 'typescript'
import type { LinkedSources } from '../../hooks/index'
import { resolve } from 'node:path'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { normalizePath } from '@hyperfrontend/project-scope/core/path'

/** The compiler, as its package exports it. */
export type Compiler = typeof TypeScript

/** One set of compiler options with the directory whose files resolve under it. */
interface Scope {
  /** The directory, as the compiler writes paths, with a trailing separator; null for every other file. */
  readonly within: string | null
  /** The options imports are resolved with. */
  readonly options: TypeScript.CompilerOptions
  /** What earlier resolutions under these options found. */
  readonly cache: TypeScript.ModuleResolutionCache
}

/**
 * The path aliases of a root, with every target absolute.
 *
 * @param root - The directory the targets are relative to, absolute
 * @param aliases - The aliases as a base configuration writes them
 * @param only - Keeps an alias by its name; every alias when omitted
 * @returns The aliases as the `paths` option of the compiler
 *
 * @example The aliases of a repository checked out beside the workspace
 * ```typescript
 * absolutePaths('/repos/acme', { '@acme/data': ['libs/data/src/index.ts'] }) // => { '@acme/data': ['/repos/acme/libs/data/src/index.ts'] }
 * ```
 */
export function absolutePaths(
  root: string,
  aliases: Readonly<Record<string, readonly string[]>>,
  only: (alias: string) => boolean = () => true
): Record<string, string[]> {
  return fromEntries(
    entries(aliases)
      .filter(([alias]) => only(alias))
      .map(([alias, targets]) => [alias, targets.map((target) => resolve(root, target))])
  )
}

/**
 * Type checks one configuration with a clone's source overrides in effect.
 *
 * @param ts - The compiler
 * @param configPath - The configuration file, absolute
 * @param linked - The sources the clone takes from outside the workspace, by root
 * @param write - Writes the diagnostics, formatted as the compiler's own command line formats them
 * @returns Whether the configuration and every file it names check without an error
 *
 * @example Checking a library against the sources of a package it installs
 * ```typescript
 * import { readOverrides } from '@hyperfrontend/workspace/hooks'
 * import ts from 'typescript'
 *
 * const { linked } = readOverrides('/repos/product')
 * checkLinked(ts, '/repos/product/libs/app/tsconfig.lib.json', linked, (text) => void process.stdout.write(text))
 * // => true, or false after writing each error, the ones in the overridden sources included
 * ```
 */
export function checkLinked(ts: Compiler, configPath: string, linked: readonly LinkedSources[], write: (text: string) => void): boolean {
  const formatHost: TypeScript.FormatDiagnosticsHost = {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
    getNewLine: () => ts.sys.newLine,
  }
  const unrecoverable: TypeScript.Diagnostic[] = []
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    { noEmit: true },
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => void unrecoverable.push(diagnostic) }
  )
  if (parsed === undefined) {
    write(ts.formatDiagnostics(unrecoverable, formatHost))
    return false
  }
  const host = ts.createCompilerHost(parsed.options)
  const canonical = (path: string): string => host.getCanonicalFileName(normalizePath(path))
  const scope = (within: string | null, options: TypeScript.CompilerOptions): Scope => ({
    within,
    options,
    cache: ts.createModuleResolutionCache(host.getCurrentDirectory(), host.getCanonicalFileName, options),
  })
  // why: inside linked sources only the aliases of their own root apply, as where those sources are at home; a base directory of the workspace would let a bare name reach the workspace's files
  const scopes = linked.map((sources) =>
    scope(`${canonical(sources.root)}/`, { ...parsed.options, baseUrl: undefined, paths: absolutePaths(sources.root, sources.aliases) })
  )
  const overridden = linked.map((sources) =>
    absolutePaths(sources.root, sources.aliases, (alias) => sources.packages.some((name) => alias === name || alias.startsWith(`${name}/`)))
  )
  // why: everywhere else the workspace's own aliases stand, and the overridden packages are added to them by name
  const outside = scope(null, { ...parsed.options, paths: fromEntries([parsed.options.paths ?? {}, ...overridden].flatMap(entries)) })
  host.resolveModuleNameLiterals = (literals, containingFile, redirected, options, sourceFile) => {
    const portable = normalizePath(containingFile)
    const file = host.getCanonicalFileName(portable)
    const inside = portable.split('/').includes('node_modules') ? undefined : scopes.find(({ within }) => file.startsWith(within as string))
    const { options: scoped, cache } = inside ?? outside
    return literals.map((literal) =>
      ts.resolveModuleName(
        literal.text,
        containingFile,
        scoped,
        host,
        cache,
        redirected,
        ts.getModeForUsageLocation(sourceFile, literal, options)
      )
    )
  }
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    projectReferences: parsed.projectReferences,
    configFileParsingDiagnostics: parsed.errors,
    host,
  })
  const diagnostics = ts.sortAndDeduplicateDiagnostics(ts.getPreEmitDiagnostics(program))
  if (diagnostics.length > 0) write(ts.formatDiagnostics(diagnostics, formatHost))
  return !diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
}
