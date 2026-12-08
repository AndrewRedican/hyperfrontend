import type { FetchInit, FetchResponse } from './api'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubPlanned } from './planned'

/** The environment of a run that can read the check runs. */
const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }

/**
 * A response with a JSON body.
 *
 * @param status - What the API answered with
 * @param body - What the response carries, serialised as JSON
 * @returns The response
 */
function respond(status: number, body: unknown): FetchResponse {
  return { ok: status < 300, status, text: async () => stringify(body) }
}

/**
 * A check-run page holding one plan check run.
 *
 * @param conclusion - How the check run concluded
 * @param text - What its output text holds
 * @returns The body of the list endpoint
 */
function page(conclusion: string | null, text?: string | null): unknown {
  return { check_runs: [{ conclusion, ...(text === undefined ? {} : { output: { text } }) }] }
}

describe('githubPlanned', () => {
  it('answers why there is no lookup without the token or the repository', () => {
    expect(githubPlanned({ GITHUB_TOKEN: 't' }, async () => respond(200, {}))).toEqual({
      value: null,
      reason: 'no GitHub token or repository',
    })
  })

  it('asks for the completed plan check runs of the commit', async () => {
    const seen: [string, FetchInit][] = []
    const { value: isPlanned } = githubPlanned({ ...ENV, GITHUB_API_URL: 'https://api.example' }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(200, { check_runs: [] })
    })
    await isPlanned?.('abc')
    expect(seen[0]?.[0]).toBe('https://api.example/repos/o/r/commits/abc/check-runs?check_name=pipeline%20plan&status=completed')
  })

  it('counts a successful main plan', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('success', stringify({ main: true }))))
    expect(await isPlanned?.('abc')).toBe(true)
  })

  it('leaves out a plan a pull request published', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('success', stringify({ main: false }))))
    expect(await isPlanned?.('abc')).toBe(false)
  })

  it('leaves out a plan that did not succeed', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('failure', stringify({ main: true }))))
    expect(await isPlanned?.('abc')).toBe(false)
  })

  it('leaves out a plan whose text is not JSON', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('success', 'truncated')))
    expect(await isPlanned?.('abc')).toBe(false)
  })

  it('leaves out a plan without output text', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('success', null)))
    expect(await isPlanned?.('abc')).toBe(false)
  })

  it('leaves out a plan without output', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(200, page('success')))
    expect(await isPlanned?.('abc')).toBe(false)
  })

  it('rejects when the API refuses', async () => {
    const { value: isPlanned } = githubPlanned(ENV, async () => respond(403, {}))
    await expect(isPlanned?.('abc')).rejects.toMatchObject({ kind: 'refused', message: expect.stringContaining('answered 403') })
  })
})
