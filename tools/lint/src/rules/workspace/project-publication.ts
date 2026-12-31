/**
 * A project's `scope:` tag agrees with whether its package publishes: `scope:public` exactly when
 * the package.json is not private, which only a library with `build` and `publish` targets may
 * be, and `scope:reserved` for a private library that holds a package name for a later release.
 *
 * @module rules/workspace/project-publication
 */

import type { JsonObjectNode, JsonPropertyNode } from '@hyperfrontend/json-utils'
import type { JsonTreeNode, RuleContext } from '@hyperfrontend/linter'
import { basename, dirname } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { isString, propertyOf, rootObject, wholeDocument } from '@hyperfrontend/linter/helpers'
import { readPackageFile } from '@hyperfrontend/workspace/lint'

/** The tag of a project whose package npm serves. */
const PUBLIC = 'scope:public'

/** The tag of a private library holding its package name for a later release. */
const RESERVED = 'scope:reserved'

const UNTAGGED =
  "This project's package.json is not private, so its package publishes to npm: tag the project 'scope:public', or set \"private\": true in the package.json."
const UNBUILT =
  'A package.json that is not private publishes, and only a library with build and publish targets publishes: add them, or set "private": true in the package.json.'
const PRIVATE_PUBLIC =
  "'scope:public' marks a package npm serves, but this project's package.json is private: tag it 'scope:reserved' when it holds the name for a later release, or 'scope:internal' when it never leaves the repository."
const PRIVATE_PUBLISH = 'A private package cannot publish: remove the publish target, or drop "private": true from the package.json.'
const RESERVED_KIND =
  "'scope:reserved' holds a package name for a later release, which only a library does: tag this project by what it is."

/**
 * The string elements of a property's array value.
 *
 * @param property - The property, if present
 * @returns The strings, empty when the property is absent or not an array
 */
function stringsOf(property: JsonPropertyNode | null): string[] {
  if (property === null || property.value.kind !== 'array') return []
  return property.value.elements.filter(isString).map((element) => element.value)
}

/**
 * Whether an object property names a target.
 *
 * @param targets - The `targets` property, if present
 * @param name - The target looked for, such as `publish`
 * @returns True when the targets object declares it
 */
function hasTarget(targets: JsonPropertyNode | null, name: string): boolean {
  return targets !== null && targets.value.kind === 'object' && propertyOf(targets.value, name) !== null
}

/**
 * Reports every disagreement between a project's tags, kind and targets and whether its package
 * publishes.
 *
 * @param root - The project file's root object
 * @param published - Whether the package.json beside it is not private
 * @param context - The rule context
 */
function check(root: JsonObjectNode, published: boolean, context: RuleContext<undefined, JsonTreeNode>): void {
  const tagsProperty = propertyOf(root, 'tags')
  const targets = propertyOf(root, 'targets')
  const tags = stringsOf(tagsProperty)
  const kind = propertyOf(root, 'projectType')
  const library = kind !== null && isString(kind.value) && kind.value.value === 'library'
  const onTags = tagsProperty === null ? wholeDocument(context.file) : { start: tagsProperty.start, end: tagsProperty.end }
  const onTargets = targets === null ? wholeDocument(context.file) : { start: targets.start, end: targets.end }
  if (published && !tags.includes(PUBLIC)) context.report({ ...onTags, message: UNTAGGED })
  if (published && !(library && hasTarget(targets, 'build') && hasTarget(targets, 'publish')))
    context.report({ ...onTargets, message: UNBUILT })
  if (!published && tags.includes(PUBLIC)) context.report({ ...onTags, message: PRIVATE_PUBLIC })
  if (!published && hasTarget(targets, 'publish')) context.report({ ...onTargets, message: PRIVATE_PUBLISH })
  if (tags.includes(RESERVED) && !library) context.report({ ...onTags, message: RESERVED_KIND })
}

export default defineRule<undefined, JsonTreeNode>({
  id: 'workspace/project-publication',
  language: 'json',
  fixable: false,
  create(context) {
    if (basename(context.file.path) !== 'project.json') return {}
    const manifest = readPackageFile(dirname(context.file.path)) as Readonly<Record<string, unknown>> | null
    // context: a project without a package.json has no package to publish, so its tags say nothing about npm.
    if (manifest === null) return {}
    const published = manifest['private'] !== true
    return {
      document(node) {
        const root = rootObject(node)
        if (root !== null) check(root, published, context)
      },
    }
  },
})
