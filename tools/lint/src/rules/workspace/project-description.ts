/**
 * A project describes itself once, in its package.json: a `description` in the `project.json`
 * beside a package.json that carries one is a second copy nothing reads, so it is reported and the
 * fix removes it.
 *
 * @module rules/workspace/project-description
 */

import type { JsonObjectNode, JsonPropertyNode } from '@hyperfrontend/json-utils'
import type { JsonTreeNode } from '@hyperfrontend/linter'
import { basename, dirname } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { rootObject } from '@hyperfrontend/linter/helpers'
import { readPackageFile } from '@hyperfrontend/workspace/lint'

const MESSAGE =
  "The package.json beside this project file carries the project's description, which the documentation site and the registry read; this copy is read by nothing and drifts from it. Run lint with --fix to remove it."

/** A span of the file, by offset. */
interface Span {
  /** Where it starts */
  start: number
  /** Where it ends, exclusive */
  end: number
}

/**
 * The span that removes a property together with the comma that separates it from a neighbour.
 *
 * @param object - The object holding the property
 * @param property - The property removed
 * @returns The offsets to delete
 */
function removalOf(object: JsonObjectNode, property: JsonPropertyNode): Span {
  const index = object.properties.indexOf(property)
  const next = object.properties[index + 1]
  if (next !== undefined) return { start: property.start, end: next.start }
  const previous = object.properties[index - 1]
  return previous === undefined ? { start: property.start, end: property.end } : { start: previous.end, end: property.end }
}

export default defineRule<undefined, JsonTreeNode>({
  id: 'workspace/project-description',
  language: 'json',
  fixable: true,
  create(context) {
    if (basename(context.file.path) !== 'project.json') return {}
    const manifest = readPackageFile(dirname(context.file.path))
    // context: a project whose package.json says nothing about it keeps its description where it is, since it is the only one.
    if (typeof manifest?.description !== 'string') return {}
    return {
      document(node) {
        const root = rootObject(node)
        if (root === null) return
        const property = root.properties.find((candidate) => candidate.key.value === 'description')
        if (property === undefined) return
        context.report({ start: property.start, end: property.end, message: MESSAGE, fix: { ...removalOf(root, property), text: '' } })
      },
    }
  },
})
