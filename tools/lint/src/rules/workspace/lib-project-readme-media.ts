/**
 * A publishable library's `project.json` lists, as its `readmeMedia` named input, the media
 * records its build reads for the distribution readme: those of the banner scene and of every
 * scene a region of the README names, in that order. Recording a scene again then selects the
 * builds that read it and no other.
 *
 * @module rules/workspace/lib-project-readme-media
 */

import type { JsonNode, JsonObjectNode, JsonPropertyNode } from '@hyperfrontend/json-utils'
import type { Fix } from '@hyperfrontend/linter'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { indentationAt, isString, wholeDocument } from '@hyperfrontend/linter/helpers'
import { parseMarkers } from '@hyperfrontend/package/readme/markers'
import { packageBanner } from '@hyperfrontend/package/readme/transform'
import { readPackageFile } from '@hyperfrontend/workspace/lint'
import { lastPropertyOf } from './shared/last-property.ts'
import { manifestRule } from './shared/manifest-rule.ts'

/** The named input the `build` target of `hf.json` names, empty there and filled by each library. */
const INPUT = 'readmeMedia'

/** Directory, relative to the workspace root, holding the committed media. */
const ASSET_ROOT = 'assets/media'

/** The scope a package's banner scene drops from its name. */
const SCOPE = '@hyperfrontend/'

/**
 * The records a library's build reads, as input patterns: every record of the banner scene and
 * of each scene a region of the README names, each scene once and in the README's order.
 *
 * @param directory - The library's directory, absolute
 * @returns The patterns, or null for a library whose build prepares no readme the rule can read
 */
function recordsRead(directory: string): string[] | null {
  const name = readPackageFile(directory)?.name
  const readme = join(directory, 'README.md')
  if (typeof name !== 'string' || name === '' || !existsSync(readme)) return null
  const regions = parseMarkers(readFileSync(readme, 'utf8')).directives.map((directive) => directive.scene)
  return [...createSet([packageBanner(name, SCOPE).scene, ...regions])].map((scene) => `{workspaceRoot}/${ASSET_ROOT}/${scene}/*.json`)
}

/**
 * Tells whether a node is the list of exactly these strings, in this order.
 *
 * @param node - What the project file writes for the named input
 * @param expected - The patterns the build reads
 * @returns True when the two agree
 */
function lists(node: JsonNode, expected: readonly string[]): boolean {
  return (
    node.kind === 'array' &&
    node.elements.length === expected.length &&
    node.elements.every((element, index) => isString(element) && element.value === expected[index])
  )
}

/**
 * The named input as it is written into a project file, one pattern to a line.
 *
 * @param expected - The patterns the build reads
 * @param indent - The whitespace before the line the property starts on
 * @returns The property's text
 */
function written(expected: readonly string[], indent: string): string {
  return `"${INPUT}": [\n${expected.map((pattern) => `${indent}  "${pattern}"`).join(',\n')}\n${indent}]`
}

/**
 * The fix that adds the named input to an object of named inputs that lacks it, ahead of the
 * inputs already there.
 *
 * @param text - The document
 * @param named - The `namedInputs` property
 * @param inputs - Its object
 * @param expected - The patterns the build reads
 * @returns The fix
 */
function addition(text: string, named: JsonPropertyNode, inputs: JsonObjectNode, expected: readonly string[]): Fix {
  const indent = indentationAt(text, named.start)
  const closing = inputs.properties.length > 0 ? ',' : `\n${indent}`
  return { start: inputs.start + 1, end: inputs.start + 1, text: `\n${indent}  ${written(expected, `${indent}  `)}${closing}` }
}

/**
 * The fix that gives a project file its named inputs, ahead of its targets.
 *
 * @param text - The document
 * @param targets - The `targets` property
 * @param expected - The patterns the build reads
 * @returns The fix
 */
function introduction(text: string, targets: JsonPropertyNode, expected: readonly string[]): Fix {
  const indent = indentationAt(text, targets.start)
  return {
    start: targets.start,
    end: targets.start,
    text: `"namedInputs": {\n${indent}  ${written(expected, `${indent}  `)}\n${indent}},\n${indent}`,
  }
}

export default manifestRule(
  'workspace/lib-project-readme-media',
  'project.json',
  (root, context) => {
    const expected = recordsRead(dirname(context.file.path))
    if (expected === null) return
    const { text } = context.file
    const message = `The build of this library reads the media records its README names. List them as the "${INPUT}" named input, in this order, so that recording one again selects this build and no other: ${expected.join(', ')}`
    const named = lastPropertyOf(root, 'namedInputs')
    if (named === null) {
      const targets = lastPropertyOf(root, 'targets')
      const where = targets === null ? wholeDocument(context.file) : { start: targets.start, end: targets.end }
      context.report({ ...where, message, fix: targets === null ? undefined : introduction(text, targets, expected) })
      return
    }
    const inputs = named.value.kind === 'object' ? named.value : null
    const declared = inputs === null ? null : lastPropertyOf(inputs, INPUT)
    if (declared !== null) {
      if (lists(declared.value, expected)) return
      const fix = { start: declared.start, end: declared.end, text: written(expected, indentationAt(text, declared.start)) }
      context.report({ start: declared.start, end: declared.end, message, fix })
      return
    }
    context.report({
      start: named.start,
      end: named.end,
      message,
      fix: inputs === null ? undefined : addition(text, named, inputs, expected),
    })
  },
  true
)
