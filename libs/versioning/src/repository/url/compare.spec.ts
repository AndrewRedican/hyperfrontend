import type { RepositoryConfig } from '../models/repository-config'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createCompareUrl } from './compare'

describe('createCompareUrl', () => {
  describe('GitHub', () => {
    const repository: RepositoryConfig = {
      platform: 'github',
      baseUrl: 'https://github.com/owner/repo',
    }

    it('creates compare URL with three dots', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://github.com/owner/repo/compare/v1.0.0...v1.1.0')
    })

    it('handles tags without v prefix', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: '1.0.0',
        toCommit: '1.1.0',
      })

      expect(url).toBe('https://github.com/owner/repo/compare/1.0.0...1.1.0')
    })

    it('handles complex tag formats', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'lib-versioning@0.0.4',
        toCommit: 'lib-versioning@0.1.0',
      })

      expect(url).toBe('https://github.com/owner/repo/compare/lib-versioning@0.0.4...lib-versioning@0.1.0')
    })
  })

  describe('GitLab', () => {
    const repository: RepositoryConfig = {
      platform: 'gitlab',
      baseUrl: 'https://gitlab.com/group/project',
    }

    it('creates compare URL with /-/ prefix and three dots', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://gitlab.com/group/project/-/compare/v1.0.0...v1.1.0')
    })

    it('handles nested groups', () => {
      const nestedRepo: RepositoryConfig = {
        platform: 'gitlab',
        baseUrl: 'https://gitlab.com/group/subgroup/project',
      }

      const url = createCompareUrl({
        repository: nestedRepo,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://gitlab.com/group/subgroup/project/-/compare/v1.0.0...v1.1.0')
    })

    it('handles self-hosted GitLab', () => {
      const selfHostedRepo: RepositoryConfig = {
        platform: 'gitlab',
        baseUrl: 'https://gitlab.mycompany.com/team/project',
      }

      const url = createCompareUrl({
        repository: selfHostedRepo,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://gitlab.mycompany.com/team/project/-/compare/v1.0.0...v1.1.0')
    })
  })

  describe('Bitbucket', () => {
    const repository: RepositoryConfig = {
      platform: 'bitbucket',
      baseUrl: 'https://bitbucket.org/owner/repo',
    }

    it('creates compare URL with reversed order and two dots', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://bitbucket.org/owner/repo/compare/v1.1.0..v1.0.0')
    })

    it('handles complex tags with reversed order', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'release-1.0.0',
        toCommit: 'release-1.1.0',
      })

      expect(url).toBe('https://bitbucket.org/owner/repo/compare/release-1.1.0..release-1.0.0')
    })
  })

  describe('Azure DevOps', () => {
    const repository: RepositoryConfig = {
      platform: 'azure-devops',
      baseUrl: 'https://dev.azure.com/org/project/_git/repo',
    }

    it('creates compare URL with query parameters and GT prefix', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://dev.azure.com/org/project/_git/repo/compare?version=GTv1.1.0&compareVersion=GTv1.0.0')
    })

    it('URL-encodes special characters in tags', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'release/1.0.0',
        toCommit: 'release/1.1.0',
      })

      expect(url).toBe('https://dev.azure.com/org/project/_git/repo/compare?version=GTrelease%2F1.1.0&compareVersion=GTrelease%2F1.0.0')
    })

    it('handles tags with @ symbol', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'lib-versioning@0.0.4',
        toCommit: 'lib-versioning@0.1.0',
      })

      expect(url).toBe(
        'https://dev.azure.com/org/project/_git/repo/compare?version=GTlib-versioning%400.1.0&compareVersion=GTlib-versioning%400.0.4'
      )
    })

    it('handles legacy visualstudio.com URLs', () => {
      const legacyRepo: RepositoryConfig = {
        platform: 'azure-devops',
        baseUrl: 'https://myorg.visualstudio.com/project/_git/repo',
      }

      const url = createCompareUrl({
        repository: legacyRepo,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://myorg.visualstudio.com/project/_git/repo/compare?version=GTv1.1.0&compareVersion=GTv1.0.0')
    })
  })

  describe('Forgejo', () => {
    it('creates compare URL with three dots', () => {
      const url = createCompareUrl({
        repository: { platform: 'forgejo', baseUrl: 'https://codeberg.org/owner/repo' },
        fromCommit: 'abc1234',
        toCommit: 'def5678',
      })

      expect(url).toBe('https://codeberg.org/owner/repo/compare/abc1234...def5678')
    })
  })

  describe('Forge', () => {
    it('creates compare URL with three dots', () => {
      const url = createCompareUrl({
        repository: { platform: 'forge', baseUrl: 'https://forge.mycompany.com/owner/repo' },
        fromCommit: 'abc1234',
        toCommit: 'def5678',
      })

      expect(url).toBe('https://forge.mycompany.com/owner/repo/compare/abc1234...def5678')
    })
  })

  describe('Characters a URL cannot hold', () => {
    it.each([
      ['github', 'https://github.com/owner/repo/compare/release%201...fix%231'],
      ['gitlab', 'https://github.com/owner/repo/-/compare/release%201...fix%231'],
      ['bitbucket', 'https://github.com/owner/repo/compare/fix%231..release%201'],
    ] as const)('percent-encodes a space and a # on %s', (platform, expected) => {
      const url = createCompareUrl({
        repository: { platform, baseUrl: 'https://github.com/owner/repo' },
        fromCommit: 'release 1',
        toCommit: 'fix#1',
      })

      expect(url).toBe(expected)
    })

    it('keeps the base URL exactly as the configuration holds it', () => {
      const url = createCompareUrl({
        repository: { platform: 'github', baseUrl: 'https://github.mycompany.com:8443/prefix/owner/repo' },
        fromCommit: 'abc1234',
        toCommit: 'def5678',
      })

      expect(url).toBe('https://github.mycompany.com:8443/prefix/owner/repo/compare/abc1234...def5678')
    })
  })

  describe('Custom platform', () => {
    it('uses formatCompareUrl when provided', () => {
      const repository: RepositoryConfig = {
        platform: 'custom',
        baseUrl: 'https://my-git.internal/repo',
        formatCompareUrl: (from, to) => `https://my-git.internal/diff/${from}/${to}`,
      }

      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://my-git.internal/diff/v1.0.0/v1.1.0')
    })

    it('returns null for custom platform without formatter', () => {
      const repository: RepositoryConfig = {
        platform: 'custom',
        baseUrl: 'https://my-git.internal/repo',
      }

      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBeNull()
    })
  })

  describe('Platform with custom formatter override', () => {
    it('uses formatCompareUrl over built-in formatter', () => {
      const repository: RepositoryConfig = {
        platform: 'github',
        baseUrl: 'https://github.mycompany.com/team/repo',
        formatCompareUrl: (from, to) => `https://github.mycompany.com/api/compare/${from}/${to}`,
      }

      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBe('https://github.mycompany.com/api/compare/v1.0.0/v1.1.0')
    })
  })

  describe('Unknown platform', () => {
    it('returns null', () => {
      const repository: RepositoryConfig = {
        platform: 'unknown',
        baseUrl: 'https://some-git.internal/repo',
      }

      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: 'v1.1.0',
      })

      expect(url).toBeNull()
    })
  })

  describe('Invalid inputs', () => {
    const repository: RepositoryConfig = {
      platform: 'github',
      baseUrl: 'https://github.com/owner/repo',
    }

    it('returns null for empty fromTag', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: '',
        toCommit: 'v1.1.0',
      })

      expect(url).toBeNull()
    })

    it('returns null for empty toTag', () => {
      const url = createCompareUrl({
        repository,
        fromCommit: 'v1.0.0',
        toCommit: '',
      })

      expect(url).toBeNull()
    })
  })
})
