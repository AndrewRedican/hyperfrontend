import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import { describe, expect, it } from '@hyperfrontend/testing'
import { parseCommitRefs, parseIssueRefs } from './line'
import { parseChangelog } from './parser'

/** A Forge instance, which claims no hostname. */
const FORGE: DeclaredHosts = { 'git.example.com': { kind: 'forge' } }

/** A self-managed Forgejo whose hostname carries none of the words it is known by. */
const FORGEJO: DeclaredHosts = { 'code.example.com': { kind: 'forgejo' } }

/**
 * A changelog whose header links to a repository's comparison page, with one item that names a commit and a pull request.
 *
 * @param repository - The repository's home page
 * @returns The markdown
 */
function changelogAt(repository: string): string {
  return `# Changelog

[Compare](${repository}/compare/v1.0.0...v1.1.0)

## [1.1.0] - 2024-01-15

### Fixes

- close the socket (abc1234) in PR #42
`
}

describe('parseChangelog with declared hosts', () => {
  it('reads the repository from a header link on a declared Forge host', () => {
    expect(parseChangelog(changelogAt('https://git.example.com/team/app'), undefined, FORGE).metadata.repositoryUrl).toBe(
      'https://git.example.com/team/app'
    )
  })

  it('reads the repository from a header link on a declared Forgejo host with a neutral hostname', () => {
    expect(parseChangelog(changelogAt('https://code.example.com/team/app'), undefined, FORGEJO).metadata.repositoryUrl).toBe(
      'https://code.example.com/team/app'
    )
  })

  it('reads no repository from a header link on a host nobody declared', () => {
    expect(parseChangelog(changelogAt('https://code.example.com/team/app')).metadata.repositoryUrl).toBeUndefined()
  })

  it('links an item on a declared Forgejo host the way Forgejo writes its pages', () => {
    const [entry] = parseChangelog(changelogAt('https://code.example.com/team/app'), 'CHANGELOG.md', FORGEJO).entries
    expect(entry?.sections[0]?.items[0]).toEqual(
      expect.objectContaining({
        commits: [{ hash: 'abc1234', shortHash: 'abc1234', url: 'https://code.example.com/team/app/commit/abc1234' }],
        references: [{ number: 42, type: 'pull-request', url: 'https://code.example.com/team/app/issues/42' }],
      })
    )
  })

  it('links no item on a host nobody declared', () => {
    const [entry] = parseChangelog(changelogAt('https://code.example.com/team/app')).entries
    expect(entry?.sections[0]?.items[0]).toEqual(
      expect.objectContaining({
        commits: [{ hash: 'abc1234', shortHash: 'abc1234', url: undefined }],
        references: [{ number: 42, type: 'pull-request', url: undefined }],
      })
    )
  })
})

describe('reference links with declared hosts', () => {
  it('links a commit on a declared Forge host', () => {
    expect(parseCommitRefs('fixed (abc1234)', 'https://git.example.com/team/app', FORGE)).toEqual([
      { hash: 'abc1234', shortHash: 'abc1234', url: 'https://git.example.com/team/app/commit/abc1234' },
    ])
  })

  it('links no issue on a declared Forge host, which has none', () => {
    expect(parseIssueRefs('closes #42', 'https://git.example.com/team/app', FORGE)).toEqual([{ number: 42, type: 'issue', url: undefined }])
  })

  it('keeps the shapes a host nobody declared has always had', () => {
    expect(parseIssueRefs('closes #42', 'https://git.example.com/team/app')).toEqual([
      { number: 42, type: 'issue', url: 'https://git.example.com/team/app/issues/42' },
    ])
  })
})
