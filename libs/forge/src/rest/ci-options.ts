/* lint-disable workspace/lib-require-jsdoc-example */
import type { CiHostOptions } from '../ci-host'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isHostRecord } from './record'

// note: What a variable's name is made of on every CI host.
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

// note: Every option a CI host adapter reads.
const OPTIONS: readonly string[] = ['files', 'fetch', 'legs', 'now', 'checkRunVariable', 'handOffFile', 'idTokenVariables']

/**
 * Tells whether a value names a variable.
 *
 * @param value - Any value of an option.
 * @returns `true` for a variable's name.
 */
function isVariableName(value: unknown): boolean {
  return typeof value === 'string' && VARIABLE_NAME.test(value)
}

/**
 * Tells whether a value reads and writes files.
 *
 * @param value - The `files` option, or anything in its place.
 * @returns `true` for an object that holds the functions `readText` and `append`.
 */
function isFiles(value: unknown): boolean {
  return isHostRecord(value) && typeof value['readText'] === 'function' && typeof value['append'] === 'function'
}

/**
 * Tells whether a value lists names of legs.
 *
 * @param value - The `legs` option.
 * @returns `true` for a list of texts that are not empty.
 */
function isLegs(value: unknown): boolean {
  return isArray(value) && value.every((leg: unknown) => typeof leg === 'string' && leg !== '')
}

/**
 * Tells whether a value maps audiences to the variables of their ID tokens.
 *
 * @param value - The `idTokenVariables` option.
 * @returns `true` for an object whose every key is a text that is not empty and whose every value names a variable.
 */
function isIdTokenVariables(value: unknown): boolean {
  return isHostRecord(value) && entries(value).every(([audience, name]) => audience !== '' && isVariableName(name))
}

/**
 * Checks the options a CI host adapter is given, every member at once.
 *
 * @param options - What the factory was given.
 * @returns The same options.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem. A value is never quoted, only a key's name.
 */
export function ciOptionsOf(options: CiHostOptions): CiHostOptions {
  const given: Readonly<Record<string, unknown>> = isHostRecord(options) ? options : {}
  const wrong = (name: string, holds: (value: unknown) => boolean): boolean => given[name] !== undefined && !holds(given[name])
  const problems = [
    ...keys(given)
      .filter((name) => !OPTIONS.includes(name) && given[name] !== undefined)
      .map((name) => `"${name}" is no option.`),
    ...(isFiles(given['files']) ? [] : ['"files" must hold the functions readText and append.']),
    ...(wrong('fetch', (value) => typeof value === 'function') ? ['"fetch" must be a function.'] : []),
    ...(wrong('legs', isLegs) ? ['"legs" must be a list of names.'] : []),
    ...(wrong('now', (value) => typeof value === 'function') ? ['"now" must be a function.'] : []),
    ...(wrong('checkRunVariable', isVariableName) ? [`"checkRunVariable" must be a variable's name.`] : []),
    ...(wrong('handOffFile', (value) => typeof value === 'string' && value !== '') ? ['"handOffFile" must be a path.'] : []),
    ...(wrong('idTokenVariables', isIdTokenVariables) ? [`"idTokenVariables" must map audiences to variables' names.`] : []),
  ]
  if (problems.length > 0) throw createTypeError(['Invalid CI host options:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  return options
}
