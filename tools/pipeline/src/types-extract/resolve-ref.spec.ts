import type { ListRemote } from './resolve-ref'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isCommitSha, resolveRef } from './resolve-ref'

const SHA = 'a'.repeat(40)
const TAG_SHA = 'b'.repeat(40)

/** The repository the refs are read from. */
const REPOSITORY = repositoryAt('https://github.com/o/r') as NonNullable<ReturnType<typeof repositoryAt>>

/**
 * A lister printing the given lines for any remote, and remembering what it was asked.
 *
 * @param lines - What `git ls-remote` prints
 * @param asked - Receives the remote and the refs of each call
 * @returns The lister
 */
function listing(lines: readonly string[], asked: unknown[] = []): ListRemote {
  return (remote, refs) => {
    asked.push([remote, refs])
    return lines.map((line) => `${line}\n`).join('')
  }
}

describe('isCommitSha', () => {
  it.each([
    [SHA, true],
    ['23.3.0', false],
    ['A'.repeat(40), false],
    ['abc', false],
  ])('classifies %s', (ref, expected) => {
    expect(isCommitSha(ref)).toBe(expected)
  })
})

describe('resolveRef', () => {
  it('returns a commit sha as is without asking the remote', () => {
    const asked: unknown[] = []
    expect({ sha: resolveRef(listing([], asked), REPOSITORY, SHA), asked }).toEqual({ sha: SHA, asked: [] })
  })

  it('asks the clone address for the tag, its peeled commit and the branch of the name', () => {
    const asked: unknown[] = []
    resolveRef(listing([`${SHA}\trefs/tags/v1`], asked), REPOSITORY, 'v1')
    expect(asked).toEqual([['https://github.com/o/r.git', ['refs/tags/v1', 'refs/tags/v1^{}', 'refs/heads/v1']]])
  })

  it('resolves a lightweight tag', () => {
    expect(resolveRef(listing([`${SHA}\trefs/tags/v1`]), REPOSITORY, 'v1')).toBe(SHA)
  })

  it('follows an annotated tag to its commit', () => {
    expect(resolveRef(listing([`${TAG_SHA}\trefs/tags/v1`, `${SHA}\trefs/tags/v1^{}`]), REPOSITORY, 'v1')).toBe(SHA)
  })

  it('resolves a branch head', () => {
    expect(resolveRef(listing([`${SHA}\trefs/heads/main`]), REPOSITORY, 'main')).toBe(SHA)
  })

  it('prefers a tag to a branch of the same name', () => {
    expect(resolveRef(listing([`${TAG_SHA}\trefs/heads/v1`, `${SHA}\trefs/tags/v1`]), REPOSITORY, 'v1')).toBe(SHA)
  })

  it('throws when neither a tag nor a branch has the name', () => {
    expect(() => resolveRef(listing(['noise']), REPOSITORY, 'nope')).toThrow('o/r: nope is neither a tag nor a branch')
  })

  it('throws when the host gives no address to clone from', () => {
    const elsewhere = { ...REPOSITORY, host: { ...REPOSITORY.host, kind: 'custom' } }
    expect(() => resolveRef(listing([]), elsewhere, 'v1')).toThrow('o/r: the host gives no address to clone from')
  })
})
