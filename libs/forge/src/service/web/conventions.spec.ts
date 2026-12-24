import type { ForgeConventions } from './conventions'
import type { RefTip } from './git'
import { createRangeError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { byDate, conventionsOf, conventionsProblems } from './conventions'

/**
 * Builds a ref.
 *
 * @param name - Its name.
 * @param created - When it was made, in seconds.
 * @returns The ref's tip.
 */
function ref(name: string, created: number): RefTip {
  return { name, id: 'a'.repeat(40), type: 'commit', commit: true, created }
}

/**
 * Orders two names as versions of three numbers after a `v`, as a consumer's function would.
 *
 * @param one - A tag's name.
 * @param other - Another.
 * @returns Negative, zero or positive, or `null` when either is no such version.
 */
function compareVersions(one: string, other: string): number | null {
  const [left, right] = [one, other].map((name) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(name))
  if (left === null || left === undefined || right === null || right === undefined) return null
  return [1, 2, 3].map((part) => Number(left[part]) - Number(right[part])).find((difference) => difference !== 0) ?? 0
}

/**
 * Builds the conventions of a consumer whose classifier answers one thing for every commit.
 *
 * @param answer - What the classifier answers, of any shape.
 * @returns The conventions as the pages use them.
 */
function classifying(answer: unknown): ReturnType<typeof conventionsOf> {
  return conventionsOf({ classify: () => answer } as unknown as ForgeConventions)
}

const TAGS = [ref('v1.2.0', 300), ref('nightly', 900), ref('v1.10.0', 100), ref('v1.0.0', 500), ref('latest', 950)]

describe('conventionsProblems', () => {
  it.each([
    ['no member', {}],
    ['both functions', { classify: () => null, compareVersions: () => null }],
    ['one function', { compareVersions: () => 0 }],
    ['a member that is left undefined', { classify: undefined }],
  ])('takes conventions of %s', (_name, conventions) => {
    expect(conventionsProblems(conventions)).toEqual([])
  })

  it.each([
    ['a text', 'conventional'],
    ['nothing', null],
    ['a function', () => null],
  ])('refuses %s whole', (_name, conventions) => {
    expect(conventionsProblems(conventions)).toEqual(['"conventions" must be an object.'])
  })

  it('names a member that is no function', () => {
    expect(conventionsProblems({ classify: 'conventional' })).toEqual(['"conventions.classify" must be a function.'])
  })

  it('names a member nobody reads', () => {
    expect(conventionsProblems({ parse: () => null })).toEqual(['"conventions.parse" is not a convention Forge reads.'])
  })

  it('names every member that is wrong, in the order they were given', () => {
    expect(conventionsProblems({ compareVersions: null, order: 'semver', classify: () => null })).toEqual([
      '"conventions.compareVersions" must be a function.',
      '"conventions.order" is not a convention Forge reads.',
    ])
  })
})

describe('byDate', () => {
  it('orders refs newest first', () => {
    expect(byDate([ref('old', 100), ref('new', 300), ref('middle', 200)]).map((tip) => tip.name)).toEqual(['new', 'middle', 'old'])
  })

  it('orders refs that are as new by name', () => {
    expect(byDate([ref('b', 100), ref('c', 100), ref('a', 100), ref('newest', 200)]).map((tip) => tip.name)).toEqual([
      'newest',
      'a',
      'b',
      'c',
    ])
  })

  it('leaves the refs it was given in their order', () => {
    const refs = [ref('old', 100), ref('new', 300)]
    byDate(refs)
    expect(refs.map((tip) => tip.name)).toEqual(['old', 'new'])
  })
})

describe('conventionsOf without conventions', () => {
  it('says commits are not classified', () => {
    expect(conventionsOf(undefined).classifies).toBe(false)
  })

  it('reads no class from a commit', () => {
    expect(conventionsOf(undefined).classOf('fix(render): escape the title')).toBeNull()
  })

  it('orders tags by date', () => {
    expect(
      conventionsOf({})
        .newestFirst(TAGS)
        .map((tag) => tag.name)
    ).toEqual(['latest', 'nightly', 'v1.0.0', 'v1.2.0', 'v1.10.0'])
  })
})

describe('conventionsOf with a classifier', () => {
  it('says commits are classified', () => {
    expect(classifying(null).classifies).toBe(true)
  })

  it('reads the class the classifier answers', () => {
    expect(classifying({ type: 'fix', breaking: false }).classOf('fix(render): escape the title')).toEqual({ type: 'fix', breaking: false })
  })

  it('keeps the type and whether it breaks, and nothing else the classifier answered', () => {
    expect(classifying({ type: 'feat', breaking: true, scope: '<b>render</b>' }).classOf('feat(render)!: stream')).toEqual({
      type: 'feat',
      breaking: true,
    })
  })

  it('answers a class that cannot be changed', () => {
    expect(isFrozen(classifying({ type: 'fix', breaking: false }).classOf('fix: a'))).toBe(true)
  })

  it.each([
    ['a text', 'yes'],
    ['a number', 1],
    ['nothing', undefined],
  ])('reads a change whose breaking is %s as one that does not break', (_name, breaking) => {
    expect(classifying({ type: 'feat', breaking }).classOf('feat: a')).toEqual({ type: 'feat', breaking: false })
  })

  it('hands the classifier the first 1,024 characters of a long first line', () => {
    const classify = jest.fn(() => null)
    conventionsOf({ classify }).classOf(`fix: ${'a'.repeat(2000)}`)
    expect(classify.mock.calls).toEqual([[`fix: ${'a'.repeat(1019)}`]])
  })

  it('takes a type of 24 lower-case letters, digits and hyphens', () => {
    expect(classifying({ type: 'build-2-of-the-pipeline0', breaking: false }).classOf('a')).toEqual({
      type: 'build-2-of-the-pipeline0',
      breaking: false,
    })
  })

  it.each([
    ['no class', null],
    ['nothing', undefined],
    ['a text', 'fix'],
    ['a class without a type', { breaking: true }],
    ['a type that is no text', { type: 7, breaking: false }],
    ['an empty type', { type: '', breaking: false }],
    ['a type of 25 characters', { type: 'a'.repeat(25), breaking: false }],
    ['a type with a capital', { type: 'Fix', breaking: false }],
    ['a type that is markup', { type: '<img src=x onerror=alert(1)>', breaking: false }],
    ['a type that ends with a line feed', { type: 'fix\n', breaking: false }],
  ])('reads no class when the classifier answers %s', (_name, answer) => {
    expect(classifying(answer).classOf('fix: a')).toBeNull()
  })

  it('reads no class when the classifier throws', () => {
    const conventions = conventionsOf({
      classify: () => {
        throw createTypeError('not a commit')
      },
    })
    expect(conventions.classOf('fix: a')).toBeNull()
  })
})

describe('conventionsOf with a version order', () => {
  it('orders the versions newest first by the order, then every other tag by date', () => {
    expect(
      conventionsOf({ compareVersions })
        .newestFirst(TAGS)
        .map((tag) => tag.name)
    ).toEqual(['v1.10.0', 'v1.2.0', 'v1.0.0', 'latest', 'nightly'])
  })

  it('leaves the tags it was given in their order', () => {
    const tags = [...TAGS]
    conventionsOf({ compareVersions }).newestFirst(tags)
    expect(tags).toEqual(TAGS)
  })

  it.each([
    [
      'throws',
      () => {
        throw createRangeError('no version')
      },
    ],
    ['answers no number', () => 'newer'],
    ['answers a number that is none', () => NaN],
    ['answers an endless number', () => Infinity],
    ['answers that nothing is a version', () => null],
  ])('orders every tag by date when the order %s', (_name, order) => {
    expect(
      conventionsOf({ compareVersions: order as unknown as ForgeConventions['compareVersions'] })
        .newestFirst(TAGS)
        .map((tag) => tag.name)
    ).toEqual(['latest', 'nightly', 'v1.0.0', 'v1.2.0', 'v1.10.0'])
  })

  it('leaves two versions as they came where the order says nothing of the pair', () => {
    const order = (one: string, other: string): number | null => (one === other ? 0 : null)
    expect(
      conventionsOf({ compareVersions: order })
        .newestFirst(TAGS)
        .map((tag) => tag.name)
    ).toEqual(TAGS.map((tag) => tag.name))
  })

  it('says commits are not classified by an order alone', () => {
    expect(conventionsOf({ compareVersions }).classifies).toBe(false)
  })
})
