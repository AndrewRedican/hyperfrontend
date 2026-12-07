import { describe, expect, it } from '@hyperfrontend/testing'
import { referenceUrlsAt } from './reference-urls'

describe('referenceUrlsAt', () => {
  describe('without a base URL', () => {
    it.each([undefined, ''])('links no commit for the base URL %p', (baseUrl) => {
      expect(referenceUrlsAt(baseUrl).commit('abc1234')).toBeUndefined()
    })

    it.each([undefined, ''])('links no reference for the base URL %p', (baseUrl) => {
      expect(referenceUrlsAt(baseUrl).reference(42, 'issue')).toBeUndefined()
    })
  })

  describe('commits', () => {
    it.each([
      ['https://github.com/owner/repo', 'https://github.com/owner/repo/commit/abc1234'],
      ['https://github.mycompany.com/team/project', 'https://github.mycompany.com/team/project/commit/abc1234'],
      ['https://gitlab.com/group/subgroup/project', 'https://gitlab.com/group/subgroup/project/-/commit/abc1234'],
      ['https://bitbucket.org/owner/repo', 'https://bitbucket.org/owner/repo/commits/abc1234'],
      ['https://codeberg.org/owner/repo', 'https://codeberg.org/owner/repo/commit/abc1234'],
    ])('links a commit of %s the way its platform writes it', (baseUrl, expected) => {
      expect(referenceUrlsAt(baseUrl).commit('abc1234')).toBe(expected)
    })

    it('links no commit on Azure DevOps, which has no built-in commit page', () => {
      expect(referenceUrlsAt('https://dev.azure.com/org/project/_git/repo').commit('abc1234')).toBeUndefined()
    })

    it.each([
      ['https://git.company.com/team/project', 'https://git.company.com/team/project/commit/abc1234'],
      ['not-a-url', 'not-a-url/commit/abc1234'],
    ])('links a commit of %s, which no platform claims, in the shape these links always had', (baseUrl, expected) => {
      expect(referenceUrlsAt(baseUrl).commit('abc1234')).toBe(expected)
    })

    it('keeps the base URL exactly as it was given', () => {
      expect(referenceUrlsAt('https://github.com/owner/repo/').commit('abc1234')).toBe('https://github.com/owner/repo//commit/abc1234')
    })
  })

  describe('issues and pull requests', () => {
    it.each(['issue', 'pull-request'] as const)(
      'links a reference worded as %s to the issue page on GitHub, where one count is shared',
      (type) => {
        expect(referenceUrlsAt('https://github.com/owner/repo').reference(42, type)).toBe('https://github.com/owner/repo/issues/42')
      }
    )

    it('links an issue to the issue page on GitLab', () => {
      expect(referenceUrlsAt('https://gitlab.com/group/project').reference(42, 'issue')).toBe(
        'https://gitlab.com/group/project/-/issues/42'
      )
    })

    it('links a pull request to the merge request page on GitLab, where each has its own count', () => {
      expect(referenceUrlsAt('https://gitlab.com/group/project').reference(42, 'pull-request')).toBe(
        'https://gitlab.com/group/project/-/merge_requests/42'
      )
    })

    it.each(['issue', 'pull-request'] as const)(
      'links no reference worded as %s on Bitbucket, which has no built-in page for either',
      (type) => {
        expect(referenceUrlsAt('https://bitbucket.org/owner/repo').reference(42, type)).toBeUndefined()
      }
    )

    it('links a reference on a host no platform claims in the shape these links always had', () => {
      expect(referenceUrlsAt('https://git.company.com/team/project').reference(42, 'pull-request')).toBe(
        'https://git.company.com/team/project/issues/42'
      )
    })
  })
})
