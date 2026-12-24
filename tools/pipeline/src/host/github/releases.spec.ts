import type { HostFetch, HostRequestInit } from '@hyperfrontend/forge'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubReleases } from './releases'

/** The environment of a job that may write releases. */
const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }

/** A request seen, as far as the cases read it. */
interface Seen {
  /** The method and the address. */
  readonly call: string
  /** The bearer it carried. */
  readonly authorization: string | undefined
}

/**
 * A host that answers each address with what the cases give, recording every request.
 *
 * @param answers - What each `<method> <address>` is answered with: a status and a body
 * @returns The request function and the requests seen
 */
function hostAnswering(answers: Readonly<Record<string, readonly [number, unknown]>>): { request: HostFetch; seen: Seen[] } {
  const seen: Seen[] = []
  const request: HostFetch = async (address: string, init: HostRequestInit) => {
    const call = `${init.method} ${address}`
    seen.push({ call, authorization: init.headers['authorization'] })
    const [status, body] = answers[call] ?? [404, {}]
    return new Response(stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return { request, seen }
}

describe('githubReleases', () => {
  it('answers why there are none without a token', () => {
    const { value, reason } = githubReleases({ GITHUB_REPOSITORY: 'o/r' }, hostAnswering({}).request)
    expect({ value, reason }).toEqual({ value: null, reason: expect.stringContaining('There is no token') })
  })

  it.each([{ GITHUB_TOKEN: 't' }, { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: '' }])(
    'answers why there are none without a repository',
    (env) => {
      expect(githubReleases(env, hostAnswering({}).request)).toEqual({ value: null, reason: expect.stringContaining('No repository') })
    }
  )

  it("finds a release by its tag on the public host, with the job's token", async () => {
    const { request, seen } = hostAnswering({
      'GET https://api.github.com/repos/o/r/releases/tags/lib-a%401.0.0': [
        200,
        { html_url: 'https://github.com/o/r/releases/tag/lib-a%401.0.0' },
      ],
    })
    const found = await githubReleases(ENV, request).value?.find('lib-a@1.0.0')
    expect({ found, seen }).toEqual({
      found: { tag: 'lib-a@1.0.0', url: 'https://github.com/o/r/releases/tag/lib-a%401.0.0' },
      seen: [{ call: 'GET https://api.github.com/repos/o/r/releases/tags/lib-a%401.0.0', authorization: 'Bearer t' }],
    })
  })

  it('asks the API root and the server the workflow names', async () => {
    const env = { ...ENV, GITHUB_SERVER_URL: 'https://github.example.com', GITHUB_API_URL: 'https://github.example.com/api/v3' }
    const { request, seen } = hostAnswering({})
    const found = await githubReleases(env, request).value?.find('lib-a@1.0.0')
    expect({ found, calls: seen.map(({ call }) => call) }).toEqual({
      found: null,
      calls: ['GET https://github.example.com/api/v3/repos/o/r/releases/tags/lib-a%401.0.0'],
    })
  })

  it('attaches files through the request it is given', () => {
    expect(typeof githubReleases(ENV, hostAnswering({}).request).value?.attach).toBe('function')
  })
})
