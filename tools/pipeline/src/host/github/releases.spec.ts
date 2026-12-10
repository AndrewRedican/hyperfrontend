import type { FetchInit, FetchResponse } from './api'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubReleases } from './releases'

/** The environment of a job that may write releases. */
const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }

/**
 * A response.
 *
 * @param status - The status code
 * @param body - What it carries
 * @returns The response
 */
function respond(status: number, body: unknown): FetchResponse {
  return { ok: status < 300, status, text: async () => stringify(body) }
}

describe('githubReleases', () => {
  it('answers why there are none without the token or the repository', () => {
    expect(githubReleases({ GITHUB_TOKEN: 't' }, async () => respond(200, {}))).toEqual({
      value: null,
      reason: 'no GitHub token or repository',
    })
  })

  it('finds a release by its tag', async () => {
    const asked: string[] = []
    const releases = githubReleases(ENV, async (url) => (asked.push(url), respond(200, { html_url: 'https://host/release' }))).value
    expect({ found: await releases?.find('lib-a@1.0.0'), asked }).toEqual({
      found: { tag: 'lib-a@1.0.0', url: 'https://host/release' },
      asked: ['https://api.github.com/repos/o/r/releases/tags/lib-a%401.0.0'],
    })
  })

  it('finds none for a tag without a release', async () => {
    expect(await githubReleases(ENV, async () => respond(404, {})).value?.find('lib-a@1.0.0')).toBeNull()
  })

  it('rejects a lookup the host refuses', async () => {
    await expect(githubReleases(ENV, async () => respond(500, {})).value?.find('lib-a@1.0.0')).rejects.toThrow('answered 500')
  })

  it('creates a release with its notes, published at once', async () => {
    const sent: FetchInit[] = []
    const releases = githubReleases(
      { ...ENV, GITHUB_API_URL: 'https://api.example' },
      async (_url, init) => (sent.push(init), respond(201, { html_url: 7 }))
    ).value
    const created = await releases?.create({ tag: 'lib-a@1.0.0', title: 'lib-a v1.0.0', notes: 'notes', prerelease: true })
    expect({ created, method: sent[0]?.method, body: parse(sent[0]?.body ?? '') }).toEqual({
      created: { tag: 'lib-a@1.0.0', url: '' },
      method: 'POST',
      body: { tag_name: 'lib-a@1.0.0', name: 'lib-a v1.0.0', body: 'notes', draft: false, prerelease: true },
    })
  })

  it('rejects a creation the host refuses', async () => {
    const releases = githubReleases(ENV, async () => respond(422, {})).value
    await expect(releases?.create({ tag: 'lib-a@1.0.0', title: 't', notes: '', prerelease: false })).rejects.toThrow('answered 422')
  })

  it('attaches nothing', () => {
    expect(githubReleases(ENV, async () => respond(200, {})).value?.attach).toBeNull()
  })
})
