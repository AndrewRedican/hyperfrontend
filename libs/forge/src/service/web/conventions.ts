import type { RefTip } from './git'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What a commit's first line says the commit is, by the conventions an instance brings. */
export type ForgeChangeClass = {
  /** The class of change, 1 to 24 lower-case letters, digits and hyphens: `feat`, `fix`, `docs`. */
  readonly type: string
  /** Whether the change breaks those who depend on what it changes. */
  readonly breaking: boolean
}

/**
 * How an instance reads commits and tags. Forge imports neither a commit convention nor a version order: the consumer brings them, and
 * without them a commit has no class and tags are ordered by date.
 */
export type ForgeConventions = {
  /** Reads a commit's first line, at most 1,024 characters of it; `null` for a line that follows no convention. */
  readonly classify?: (subject: string) => ForgeChangeClass | null
  /** Orders two tags' names as versions: negative when the first is the older, positive when it is the newer, 0 for equals; `null` when either is no version. */
  readonly compareVersions?: (one: string, other: string) => number | null
}

/** The conventions as the pages use them: what a consumer's function throws or answers out of shape reads as no convention. */
export interface Conventions {
  /** Whether commits are classified at all. */
  readonly classifies: boolean
  /** Reads a commit's first line; `null` for a commit without a class. */
  classOf(subject: string): ForgeChangeClass | null
  /** Orders tags newest first: versions by their order, then everything else by date, and all by date without a version order. */
  newestFirst(tags: readonly RefTip[]): readonly RefTip[]
}

const TYPE = /^[a-z0-9-]+$/

/**
 * Checks the conventions as a consumer gave them: an object whose members are the two functions and nothing else.
 *
 * @param conventions - The option as given.
 * @returns The lines of what is wrong; none for conventions that can be used.
 *
 * @example A member that is no function
 * ```typescript
 * conventionsProblems({ classify: 'conventional' })
 * // => ['"conventions.classify" must be a function.']
 * ```
 */
export function conventionsProblems(conventions: unknown): string[] {
  if (typeof conventions !== 'object' || conventions === null) return ['"conventions" must be an object.']
  const given = conventions as Readonly<Record<string, unknown>>
  return keys(given).flatMap((name) =>
    name !== 'classify' && name !== 'compareVersions'
      ? [`"conventions.${name}" is not a convention Forge reads.`]
      : given[name] === undefined || typeof given[name] === 'function'
        ? []
        : [`"conventions.${name}" must be a function.`]
  )
}

/**
 * Orders refs newest first by date, and by name where two are as new.
 *
 * @param refs - The branches or the tags.
 * @returns The refs in the order their page shows them.
 *
 * @example Branches, the latest first
 * ```typescript
 * byDate([...refs.heads.values()])
 * ```
 */
export function byDate(refs: readonly RefTip[]): readonly RefTip[] {
  return [...refs].sort((left, right) => right.created - left.created || (left.name < right.name ? -1 : 1))
}

/**
 * Wraps a consumer's conventions for the pages: a function that throws, or answers something that is no class or no number, reads as
 * no convention for that commit or that order, so a page never fails on what a repository holds.
 *
 * @param given - The option, or nothing.
 * @returns The conventions as the pages use them.
 *
 * @example With versioning's parser and order
 * ```typescript
 * const conventions = conventionsOf({ classify, compareVersions })
 * conventions.classOf('fix(render): escape the title') // => { type: 'fix', breaking: false }
 * ```
 */
export function conventionsOf(given: ForgeConventions | undefined): Conventions {
  const classify = given?.classify
  const compare = given?.compareVersions
  const order = (one: string, other: string): number | null => {
    try {
      const answer = (compare as (one: string, other: string) => number | null)(one, other)
      return typeof answer === 'number' && isFinite(answer) ? answer : null
    } catch {
      return null
    }
  }
  return freeze({
    classifies: classify !== undefined,
    classOf: (subject: string) => {
      if (classify === undefined) return null
      try {
        const answer = classify(subject.slice(0, 1024))
        return answer !== null && typeof answer.type === 'string' && answer.type.length <= 24 && TYPE.test(answer.type)
          ? freeze({ type: answer.type, breaking: answer.breaking === true })
          : null
      } catch {
        return null
      }
    },
    newestFirst: (tags: readonly RefTip[]) => {
      if (compare === undefined) return byDate(tags)
      const versions = tags.filter((tag) => order(tag.name, tag.name) !== null)
      return [
        ...[...versions].sort((left, right) => order(right.name, left.name) ?? 0),
        ...byDate(tags.filter((tag) => !versions.includes(tag))),
      ]
    },
  })
}
