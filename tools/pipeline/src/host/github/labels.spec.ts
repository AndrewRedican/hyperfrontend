import type { FetchResponse } from './api'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubLabels } from './labels'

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

describe('githubLabels', () => {
  it('reads nothing without the token or the repository', () => {
    expect(githubLabels({ GITHUB_REPOSITORY: 'o/r' }, async () => respond(200, []))).toBeNull()
  })

  it("reads the names of a pull request's labels as they are now", async () => {
    const asked: string[] = []
    const labels = githubLabels(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async (url) => (asked.push(url), respond(200, { labels: [{ name: 'a' }, { name: 3 }, {}] }))
    )
    expect({ names: await labels?.('7'), asked }).toEqual({ names: ['a'], asked: ['https://api.github.com/repos/o/r/pulls/7'] })
  })

  it('reads no labels of a pull request that carries none', async () => {
    expect(await githubLabels({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(200, {}))?.('7')).toEqual([])
  })

  it('rejects when the host does not answer with the labels', async () => {
    await expect(githubLabels({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(404, {}))?.('7')).rejects.toThrow(
      'answered 404'
    )
  })
})
