import type { HostFetch, HostRequestInit } from '@hyperfrontend/forge'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubChanges } from './change-requests'

/** A request seen, as far as the cases read it. */
interface Seen {
  /** The method and the address. */
  readonly call: string
  /** The bearer it carried. */
  readonly authorization: string | undefined
  /** The JSON it sent, or null. */
  readonly body: unknown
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
    seen.push({ call, authorization: init.headers['authorization'], body: typeof init.body === 'string' ? parse(init.body) : null })
    const [status, body] = answers[call] ?? [404, {}]
    return new Response(status === 204 ? null : stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return { request, seen }
}

describe('githubChanges', () => {
  it('answers why there are none without a token', () => {
    expect(githubChanges({ GITHUB_REPOSITORY: 'o/r' }, hostAnswering({}).request).value).toBeNull()
  })

  it.each([{ GITHUB_TOKEN: 't' }, { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: '' }])(
    'answers why there are none without the repository: %j',
    (env) => {
      expect(githubChanges(env, hostAnswering({}).request).value).toBeNull()
    }
  )

  it("reads a pull request's labels as they are now, with the job's token", async () => {
    const { request, seen } = hostAnswering({
      'GET https://api.github.com/repos/o/r/pulls/7': [
        200,
        {
          number: 7,
          html_url: 'https://github.com/o/r/pull/7',
          title: 't',
          state: 'open',
          head: { ref: 'topic', sha: 'a'.repeat(40), repo: { id: 1 } },
          base: { ref: 'main', repo: { id: 1 } },
          labels: [{ name: 'binary-budget-approved' }],
        },
      ],
    })
    const changes = githubChanges({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, request).value
    expect({ labels: (await changes?.get('7'))?.labels, seen: seen.map(({ call, authorization }) => `${call} ${authorization}`) }).toEqual({
      labels: ['binary-budget-approved'],
      seen: ['GET https://api.github.com/repos/o/r/pulls/7 Bearer t'],
    })
  })

  it('marks the notes it writes under the prefix the notes posted before it carry', async () => {
    const { request, seen } = hostAnswering({
      'GET https://api.github.com/repos/o/r/issues/7/comments?per_page=100': [200, []],
      'POST https://api.github.com/repos/o/r/issues/7/comments': [201, { id: 1 }],
    })
    await githubChanges({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, request).value?.setNote('7', 'version-check', 'failed')
    const posted = seen.find((item) => item.call.startsWith('POST'))?.body as { body: string } | undefined
    expect(posted?.body.split(/\r?\n/)[0]).toBe('<!-- hyperfrontend-version-check -->')
  })
})
