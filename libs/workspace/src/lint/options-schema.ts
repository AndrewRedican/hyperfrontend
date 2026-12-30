/**
 * An executor's or generator's `schema.json` is generated from the options type of the module
 * its manifest names: the rule reports where the file departs from what the type and its tags
 * imply, and its fix writes the schema anew.
 *
 * @module lint/options-schema
 */

import type { JsonArrayNode, JsonNode } from '@hyperfrontend/json-utils'
import type { JsonDocument, JsonTreeNode } from '@hyperfrontend/linter'
import type { ProjectRecord } from '../graph/model'
import type { Contribution } from '../runner/packages'
import { dirname, join, relative } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, keys, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { defineRule } from '@hyperfrontend/linter'
import { workspaceRelativePath } from '@hyperfrontend/project-scope/core/path'
import { readJson, workspaceGraph } from '../graph'
import { moduleFile, packagedFile } from '../runner/packages'
import { baseConfigRootOf } from './shared/aliases'
import { impliedSchema } from './shared/options-schema'

/** The contributions a package's manifest names, with the key each entry names its module under. */
const MODULE_KEYS: Readonly<Record<Contribution, string>> = { executors: 'implementation', generators: 'factory' }

/** The longest value a message quotes. */
const QUOTED_LENGTH = 60

/** An entry of an executors or generators manifest, as far as the rule reads it. */
interface ManifestEntry {
  /** The module, under `implementation` or `factory`. */
  readonly [key: string]: unknown
  /** The options schema. */
  readonly schema?: unknown
  /** What the executor or generator does. */
  readonly description?: unknown
}

/** The manifest entry naming a schema, with what the rule needs to rebuild it. */
interface SchemaSource {
  /** The module implementing it, absolute. */
  readonly file: string
  /** Whether it is an executor or a generator. */
  readonly contribution: Contribution
  /** The description the entry gives. */
  readonly description: string | undefined
  /** Every module the project's manifests name, absolute, compiled together. */
  readonly modules: readonly string[]
}

/** Where a schema departs from the one implied, and how. */
interface Difference {
  /** The keys and indices down to the place. */
  readonly pointer: readonly string[]
  /** What is wrong there, as the end of a sentence. */
  readonly reason: string
}

/**
 * A value as a message quotes it.
 *
 * @param value - Any JSON value
 * @returns Its JSON, cut short past a length
 */
function quoted(value: unknown): string {
  const text = stringify(value)
  return text.length > QUOTED_LENGTH ? `${text.slice(0, QUOTED_LENGTH - 1)}…` : text
}

/**
 * Whether a value is a JSON object.
 *
 * @param value - Any JSON value
 * @returns Whether it is neither an array nor a primitive
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * The first place a schema departs from the one implied, keys taken in the implied order.
 *
 * @param actual - The schema, or a part of it
 * @param expected - The implied schema, or the same part of it
 * @param pointer - The keys and indices down to the parts
 * @returns The place and how it departs, or undefined where the two are the same
 */
function firstDifference(actual: unknown, expected: unknown, pointer: readonly string[]): Difference | undefined {
  if (isArray(actual) && isArray(expected)) {
    for (let index = 0; index < expected.length || index < actual.length; index++) {
      const here = [...pointer, `${index}`]
      if (index >= actual.length) return { pointer: here, reason: `is missing, where the options imply ${quoted(expected[index])}` }
      if (index >= expected.length) return { pointer: here, reason: 'is not implied by the options' }
      const found = firstDifference(actual[index], expected[index], here)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (isRecord(actual) && isRecord(expected)) {
    for (const key of keys(expected)) {
      if (!(key in actual)) return { pointer: [...pointer, key], reason: `is missing, where the options imply ${quoted(expected[key])}` }
    }
    for (const key of keys(actual)) {
      if (!(key in expected)) return { pointer: [...pointer, key], reason: 'is not implied by the options' }
    }
    for (const [key, value] of entries(expected)) {
      const found = firstDifference(actual[key], value, [...pointer, key])
      if (found !== undefined) return found
    }
    return stringify(keys(actual)) === stringify(keys(expected))
      ? undefined
      : { pointer, reason: 'lists its keys in another order than the options' }
  }
  return stringify(actual) === stringify(expected)
    ? undefined
    : { pointer, reason: `is ${quoted(actual)}, where the options imply ${quoted(expected)}` }
}

/**
 * The node at a place in the document, or the nearest one above it that exists.
 *
 * @param root - The document's root value
 * @param pointer - The keys and indices down to the place
 * @returns The node at the place, else its nearest ancestor that the document holds
 */
function nodeAt(root: JsonNode, pointer: readonly string[]): JsonNode {
  let node = root
  for (const step of pointer) {
    // why: a difference only descends into an object or array the parsed text holds, and where a key is written twice the parsed text holds the last
    const next =
      node.kind === 'object'
        ? [...node.properties].reverse().find((property) => property.key.value === step)?.value
        : (node as JsonArrayNode).elements[Number(step)]
    if (next === undefined) break
    node = next
  }
  return node
}

/**
 * The manifest entry whose schema is a file, from the manifests of the project holding it.
 *
 * @param root - The workspace root, absolute
 * @param project - The project holding the file
 * @param path - The file, absolute
 * @returns The entry's module and contribution, or undefined when no entry names the file
 */
function schemaSource(root: string, project: ProjectRecord, path: string): SchemaSource | undefined {
  const modules: string[] = []
  let found: Omit<SchemaSource, 'modules'> | undefined
  for (const contribution of keys(MODULE_KEYS) as Contribution[]) {
    const written = project.manifest?.[contribution]
    if (written === undefined) continue
    const manifestFile = join(root, project.root, written)
    const directory = dirname(manifestFile)
    const listed = readJson<Partial<Record<Contribution, Record<string, ManifestEntry>>>>(manifestFile)?.[contribution] ?? {}
    for (const entry of values(listed)) {
      const module = entry[MODULE_KEYS[contribution]]
      const file = typeof module === 'string' ? moduleFile(directory, module) : undefined
      if (file === undefined) continue
      modules.push(file)
      if (found === undefined && typeof entry.schema === 'string' && packagedFile(directory, entry.schema) === path) {
        found = { file, contribution, description: typeof entry.description === 'string' ? entry.description : undefined }
      }
    }
  }
  return found === undefined ? undefined : { ...found, modules }
}

export default /*#__PURE__*/ defineRule<undefined, JsonTreeNode>({
  id: 'projects/options-schema',
  language: 'json',
  fixable: true,
  create(context) {
    const path = context.file.path
    const root = baseConfigRootOf(dirname(path))
    if (root === null) return {}
    const project = workspaceGraph(root).projectOf(workspaceRelativePath(root, path))
    const source = project === null ? undefined : schemaSource(root, project, path)
    if (project === null || source === undefined) return {}
    return {
      document(node) {
        const { root: value } = node as JsonDocument
        const module = relative(dirname(path), source.file)
        const implied = impliedSchema(join(root, project.root), source.modules, source.file, source.contribution, source.description)
        if (implied.schema === undefined || implied.problems.length > 0) {
          for (const problem of implied.problems)
            context.report({
              start: value.start,
              end: value.end,
              message: `${problem} The schema is generated from the options of ${module}.`,
            })
          return
        }
        const { schema } = implied
        const difference = firstDifference(parse(context.file.text) as unknown, schema, [])
        if (difference === undefined) return
        const place = nodeAt(value, difference.pointer)
        const where = difference.pointer.length === 0 ? 'The schema' : difference.pointer.map((step) => `/${step}`).join('')
        context.report({
          start: place.start,
          end: place.end,
          message: `${where} ${difference.reason}. The schema is generated from the options of ${module}: run the fix to write it anew.`,
          fix: { start: 0, end: context.file.text.length, text: `${stringify(schema, null, 2)}\n` },
        })
      },
    }
  },
})
