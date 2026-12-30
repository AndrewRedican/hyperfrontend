/**
 * The entry points of each mirrored entry of a publishable library export the same names, each
 * a value on every platform or a type on every platform, every type from one shared declaration;
 * and the library's parity file holds the compiler's proof, current, that every value each
 * platform declares for itself has one type.
 *
 * @module rules/workspace/lib-isomorphic-exports
 */

import type { Node } from '@hyperfrontend/linter'
import type { MirroredEntry, MirroredName } from './shared/isomorphic.ts'
import { dirname, join, resolve } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { isPublishableLibrary, projectRootOf, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { PARITY_FILE, RUNTIME_NAMES, displayPath, isomorphicGroups, isShared, mirroredNames, parityText } from './shared/isomorphic.ts'

/**
 * What the rule reports for a name another platform's entry point exports and this one does not.
 *
 * @param name - The exported name
 * @param subpath - This entry point's export key
 * @param others - The export keys of the entry points exporting it
 * @returns The message
 */
export function missingName(name: string, subpath: string, others: readonly string[]): string {
  return `'${subpath}' exports no '${name}', which its isomorphic mirror ${others.join(' and ')} exports. Every platform of a mirrored entry exports the same names.`
}

/**
 * What the rule reports for a name exported as a type on one platform and as a value on another.
 *
 * @param name - The exported name
 * @param asType - The export keys exporting it as a type only
 * @param asValue - The export keys exporting it as a value
 * @returns The message
 */
export function mixedKinds(name: string, asType: readonly string[], asValue: readonly string[]): string {
  return `'${name}' is a type in ${asType.join(' and ')} but a value in ${asValue.join(' and ')}. A mirrored name is a value on every platform or a type on every platform.`
}

/**
 * What the rule reports for a type declared once per platform.
 *
 * @param name - The name the type is exported under
 * @param where - Where each platform declares it
 * @returns The message
 */
export function separateType(name: string, where: readonly string[]): string {
  return `Type '${name}' is declared separately for each platform (${where.join(', ')}). An isomorphic type is one contract: declare it once, in code every platform shares, and re-export it from each entry point.`
}

/** What the rule reports for a parity file that is not what the groups make. */
export const STALE_PARITY =
  'This file is not the parity proof the isomorphic groups of project.json make. Run lint with --fix to write it again; edit project.json or the entry points instead of this file.'

/** What the rule reports for a parity file in a library that declares no mirrored entry. */
export const UNUSED_PARITY =
  'This library declares no isomorphic group with mirrored entry points, so it has no parity proof to keep: delete this file.'

/**
 * Where a module exports a name: the declaration or specifier that does.
 *
 * @param program - The module's program
 * @param name - The exported name
 * @returns The node, or null when the module exports the name in no statement of its own
 */
function exportSite(program: Node, name: string): Node | null {
  for (const statement of program.body as readonly Node[]) {
    if (statement.kind !== 'ExportNamedDeclaration') continue
    for (const specifier of statement.specifiers as readonly Node[]) {
      const exported = specifier.exported as Node
      if ((exported.kind === 'Identifier' ? exported.name : exported.value) === name) return specifier
    }
    const declaration = statement.declaration as Node | null
    if (declaration === null) continue
    const declared =
      declaration.kind === 'VariableDeclaration'
        ? (declaration.declarations as readonly Node[]).map((declarator) => declarator.id as Node)
        : [declaration.id as Node | null]
    if (declared.some((id) => id?.kind === 'Identifier' && id.name === name)) return statement
  }
  return null
}

/**
 * The problems one mirrored name has on one platform's entry point.
 *
 * @param mirrored - The name, as each platform has it
 * @param entry - The mirrored entry
 * @param runtime - The platform whose entry point is linted
 * @param workspaceRoot - The workspace's root, for the paths a message names
 * @returns The messages
 */
function problemsOf(mirrored: MirroredName, entry: MirroredEntry, runtime: string, workspaceRoot: string): string[] {
  const own = mirrored.platforms.find((platform) => platform.runtime === runtime)
  const subpath = entry.mirrors.find((mirror) => mirror.runtime === runtime)?.subpath as string
  if (own === undefined)
    return [
      missingName(
        mirrored.name,
        subpath,
        mirrored.platforms.map((platform) => platform.subpath)
      ),
    ]
  const asType = mirrored.platforms.filter(({ typeOnly }) => typeOnly).map((platform) => platform.subpath)
  if (asType.length > 0 && asType.length < mirrored.platforms.length) {
    return [
      mixedKinds(
        mirrored.name,
        asType,
        mirrored.platforms.filter(({ typeOnly }) => !typeOnly).map((platform) => platform.subpath)
      ),
    ]
  }
  const resolved = mirrored.platforms.every(({ declarations }) => declarations.every(({ node }) => node !== null))
  if (own.typeOnly && resolved && mirrored.platforms.length > 1 && !isShared(mirrored)) {
    return [
      separateType(
        mirrored.name,
        mirrored.platforms.map(
          ({ runtime: other, declarations }) => `${RUNTIME_NAMES[other]}: ${displayPath(workspaceRoot, declarations[0]?.file as string)}`
        )
      ),
    ]
  }
  return []
}

export default defineRule<undefined, Node>({
  id: 'workspace/lib-isomorphic-exports',
  language: 'code',
  fixable: true,
  create(context) {
    const libraryRoot = projectRootOf(dirname(context.file.path))
    if (libraryRoot === null || !isPublishableLibrary(libraryRoot)) return {}
    const file = resolve(context.file.path)
    if (file === join(libraryRoot, PARITY_FILE)) {
      return {
        Program(program) {
          const expected = parityText(libraryRoot)
          if (expected === null) context.report({ start: program.start, end: program.end, message: UNUSED_PARITY })
          else if (context.file.text !== expected) {
            context.report({
              start: 0,
              end: context.file.text.length,
              message: STALE_PARITY,
              fix: { start: 0, end: context.file.text.length, text: expected },
            })
          }
        },
      }
    }
    const linted = isomorphicGroups(libraryRoot)
      .flatMap(({ entries }) => entries)
      .flatMap((entry) => entry.mirrors.filter(({ source }) => source === file).map(({ runtime }) => ({ entry, runtime })))
    if (linted.length === 0) return {}
    // why: the library's package.json is a workspace root's last marker, so a root is always found.
    const workspaceRoot = workspaceRootOf(libraryRoot) as string
    return {
      Program(program) {
        const first = (program.body as readonly Node[])[0] ?? program
        for (const { entry, runtime } of linted) {
          for (const mirrored of mirroredNames(entry)) {
            for (const message of problemsOf(mirrored, entry, runtime, workspaceRoot)) {
              const site = exportSite(program, mirrored.name) ?? first
              context.report({ start: site.start, end: site.end, message })
            }
          }
        }
      },
    }
  },
})
