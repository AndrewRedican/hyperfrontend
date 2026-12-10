/**
 * No two targets of a project write coverage into directories that overlap. The test executor
 * empties a target's coverage directory when it starts, so where one directory holds another, a
 * run of the outer target deletes the report the inner one is still writing.
 *
 * @module rules/workspace/coverage-directories-apart
 */

import type { JsonNode, JsonObjectNode, JsonPropertyNode, JsonSpan } from '@hyperfrontend/json-utils'
import type { JsonTreeNode, RuleContext } from '@hyperfrontend/linter'
import { basename } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { isString, propertyOf, rootObject } from '@hyperfrontend/linter/helpers'

/** A target that writes coverage, with where it writes it. */
interface Owner {
  /** The target's name. */
  readonly target: string
  /** The directory, workspace-relative, with `{projectRoot}` as written. */
  readonly directory: string
  /** What a report about the target points at. */
  readonly where: JsonSpan
}

/** The target every project runs its specs as, declared in its `project.json` or left to the workspace's defaults. */
const TEST_TARGET = 'test'

/** The executor that writes a coverage directory. */
const TEST_EXECUTOR = '@hyperfrontend/workspace:test'

/** Where the executor writes when a target's options name no directory. */
const DEFAULT_DIRECTORY = 'coverage/{projectRoot}'

/** How a directory may spell the workspace root it is relative to anyway. */
const WORKSPACE_ROOT = '{workspaceRoot}/'

/**
 * A directory as two of them are compared: without the workspace root's token and without a closing slash.
 *
 * @param written - The directory as the options name it
 * @returns The directory, workspace-relative
 */
function plain(written: string): string {
  const relative = written.startsWith(WORKSPACE_ROOT) ? written.slice(WORKSPACE_ROOT.length) : written
  return relative.endsWith('/') ? relative.slice(0, -1) : relative
}

/**
 * A property of a JSON value that may be no object at all.
 *
 * @param node - The value, or nothing
 * @param name - The property
 * @returns The property, or null where the value is no object or has none of that name
 */
function memberOf(node: JsonNode | undefined, name: string): JsonPropertyNode | null {
  return node !== undefined && node.kind === 'object' ? propertyOf(node, name) : null
}

/**
 * The coverage a declared target writes: the directory its options name, else the default for a target the test executor runs.
 *
 * @param target - One property of `targets`
 * @returns The target with its directory, or null for a target that writes no coverage
 */
function ownerOf(target: JsonPropertyNode): Owner | null {
  const name = target.key.value as string
  const named = memberOf(memberOf(target.value, 'options')?.value, 'coverageDirectory')
  if (named !== null && isString(named.value)) return { target: name, directory: plain(named.value.value), where: named }
  const executor = memberOf(target.value, 'executor')?.value
  const runsSpecs = name === TEST_TARGET || (executor !== undefined && isString(executor) && executor.value === TEST_EXECUTOR)
  return runsSpecs ? { target: name, directory: DEFAULT_DIRECTORY, where: target.key } : null
}

/**
 * Every target of a project that writes coverage, the `test` target among them even where the project leaves it to the workspace's defaults.
 *
 * @param targets - The `targets` object
 * @returns The targets in source order, an undeclared `test` first
 */
function ownersOf(targets: JsonObjectNode): readonly Owner[] {
  const declared = targets.properties.map(ownerOf).filter((owner) => owner !== null)
  return declared.some((owner) => owner.target === TEST_TARGET)
    ? declared
    : [{ target: TEST_TARGET, directory: DEFAULT_DIRECTORY, where: targets }, ...declared]
}

/**
 * Whether one directory is the other, lies inside it or holds it.
 *
 * @param one - A directory
 * @param other - Another
 * @returns True when emptying either would delete files of the other
 */
function overlap(one: string, other: string): boolean {
  return one === other || one.startsWith(`${other}/`) || other.startsWith(`${one}/`)
}

export default defineRule<undefined, JsonTreeNode>({
  id: 'workspace/coverage-directories-apart',
  language: 'json',
  fixable: false,
  create(context: RuleContext<undefined, JsonTreeNode>) {
    if (basename(context.file.path) !== 'project.json') return {}
    return {
      document(node) {
        const root = rootObject(node)
        const targets = root === null ? undefined : propertyOf(root, 'targets')?.value
        if (targets === undefined || targets.kind !== 'object') return
        const owners = ownersOf(targets)
        owners.forEach((owner, index) => {
          const earlier = owners.slice(0, index).find((other) => overlap(other.directory, owner.directory))
          if (earlier === undefined) return
          context.report({
            start: owner.where.start,
            end: owner.where.end,
            message: `Target '${owner.target}' writes its coverage to '${owner.directory}', which overlaps '${earlier.directory}' of target '${earlier.target}'. The test executor empties a target's coverage directory when it starts, so a run of one deletes the report the other is still writing. Name a directory outside it, such as 'coverage/${owner.target}/{projectRoot}'.`,
          })
        })
      },
    }
  },
})
