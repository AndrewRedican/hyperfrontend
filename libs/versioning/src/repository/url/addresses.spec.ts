import type { RepositoryConfig } from '../models/repository-config'
import { describe, expect, it } from '@hyperfrontend/testing'
import { addressesFor, createCommitUrl, createFileUrl, createIssueUrl } from './addresses'

const github: RepositoryConfig = { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
const gitlab: RepositoryConfig = { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/subgroup/project' }
const bitbucket: RepositoryConfig = { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/owner/repo' }
const azureDevOps: RepositoryConfig = { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/project/_git/repo' }
const forgejo: RepositoryConfig = { platform: 'forgejo', baseUrl: 'https://codeberg.org/owner/repo' }
const forge: RepositoryConfig = { platform: 'forge', baseUrl: 'https://forge.mycompany.com/owner/repo' }
const unknown: RepositoryConfig = { platform: 'unknown', baseUrl: 'https://git.company.com/team/project' }
const custom: RepositoryConfig = {
  platform: 'custom',
  baseUrl: 'https://git.company.com/team/project',
  formatCompareUrl: (from, to) => `https://git.company.com/diff/${from}/${to}`,
}

describe('addressesFor', () => {
  it.each([unknown, custom])('returns null for the platform $platform, which has no built-in addresses', (repository) => {
    expect(addressesFor(repository)).toBeNull()
  })

  it('describes the repository by the platform the configuration names, not by the hostname of its base URL', () => {
    expect(addressesFor({ platform: 'gitlab', baseUrl: 'https://code.mycompany.com:8443/group/project' })?.repository).toEqual({
      host: { kind: 'gitlab', origin: 'https://code.mycompany.com:8443', numbering: 'separate' },
      path: 'group/project',
      base: 'https://code.mycompany.com:8443/group/project',
    })
  })

  it('writes every address below the base URL exactly as the configuration holds it', () => {
    expect(addressesFor({ platform: 'github', baseUrl: 'https://github.mycompany.com/prefix/owner/repo' })?.changeRequest('42')).toBe(
      'https://github.mycompany.com/prefix/owner/repo/pull/42'
    )
  })
})

describe('createCommitUrl', () => {
  it.each([
    [github, 'https://github.com/owner/repo/commit/abc1234'],
    [gitlab, 'https://gitlab.com/group/subgroup/project/-/commit/abc1234'],
    [bitbucket, 'https://bitbucket.org/owner/repo/commits/abc1234'],
    [forgejo, 'https://codeberg.org/owner/repo/commit/abc1234'],
    [forge, 'https://forge.mycompany.com/owner/repo/commit/abc1234'],
  ])('writes the commit page of $platform', (repository, expected) => {
    expect(createCommitUrl(repository, 'abc1234')).toBe(expected)
  })

  it.each([azureDevOps, unknown, custom])('returns null for $platform, which has no built-in commit page', (repository) => {
    expect(createCommitUrl(repository, 'abc1234')).toBeNull()
  })
})

describe('createIssueUrl', () => {
  it.each([
    [github, 'https://github.com/owner/repo/issues/42'],
    [gitlab, 'https://gitlab.com/group/subgroup/project/-/issues/42'],
    [forgejo, 'https://codeberg.org/owner/repo/issues/42'],
  ])('writes the issue page of $platform', (repository, expected) => {
    expect(createIssueUrl(repository, 42)).toBe(expected)
  })

  it('takes an id that is text', () => {
    expect(createIssueUrl(github, '42')).toBe('https://github.com/owner/repo/issues/42')
  })

  it.each([bitbucket, azureDevOps, forge, unknown, custom])(
    'returns null for $platform, which has no built-in issue page',
    (repository) => {
      expect(createIssueUrl(repository, 42)).toBeNull()
    }
  )
})

describe('createFileUrl', () => {
  it.each([
    [github, 'https://github.com/owner/repo/blob/HEAD/LICENSE'],
    [gitlab, 'https://gitlab.com/group/subgroup/project/-/blob/HEAD/LICENSE'],
    [bitbucket, 'https://bitbucket.org/owner/repo/src/HEAD/LICENSE'],
    [forge, 'https://forge.mycompany.com/owner/repo/blob/HEAD/LICENSE'],
  ])('writes a file on the default branch of $platform', (repository, expected) => {
    expect(createFileUrl(repository, { revision: { kind: 'default' }, path: 'LICENSE' })).toBe(expected)
  })

  it.each([forgejo, azureDevOps, unknown, custom])(
    'returns null for a file on the default branch of $platform, which has no built-in page for it',
    (repository) => {
      expect(createFileUrl(repository, { revision: { kind: 'default' }, path: 'LICENSE' })).toBeNull()
    }
  )

  it('writes a file at a tag with the lines to point at', () => {
    expect(createFileUrl(github, { revision: { kind: 'tag', name: 'v1.2.0' }, path: 'src/index.ts', lines: { from: 3, to: 9 } })).toBe(
      'https://github.com/owner/repo/blob/v1.2.0/src/index.ts#L3-L9'
    )
  })

  it('writes the kind of a revision into a Forgejo file page', () => {
    expect(createFileUrl(forgejo, { revision: { kind: 'branch', name: 'main' }, path: 'src/index.ts' })).toBe(
      'https://codeberg.org/owner/repo/src/branch/main/src/index.ts'
    )
  })
})
