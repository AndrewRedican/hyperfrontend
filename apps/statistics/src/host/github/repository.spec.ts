import type { FakeGithub } from '../../__test-utils__/fake-github'
import type { RepositoryFacts } from '../../repository/facts'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createFakeGithub, GITHUB_API } from '../../__test-utils__/fake-github'
import { pacedRequests } from '../../upstream/paced'
import { githubRepositoryFacts } from './repository'

/**
 * The adapter, reading through a transport.
 *
 * @param transport - Answers each request.
 * @param token - The token it asks with, or null.
 * @returns The GitHub adapter on that transport.
 */
function adapterOn(transport: FakeGithub['fetch'], token: string | null = null): RepositoryFacts {
  const paced = pacedRequests(
    (url, headers) => transport(url, { signal: new AbortController().signal, headers }),
    () => promiseResolve(),
    0,
    () => undefined
  )
  return githubRepositoryFacts({ api: GITHUB_API, path: 'acme/app', paced, token })
}

/**
 * A transport that answers the repository and the contributors file with the statuses and bodies given.
 *
 * @param repository - The repository's answer.
 * @param contributors - The contributors file's answer.
 * @returns The transport.
 */
function answering(repository: () => Response, contributors: () => Response): FakeGithub['fetch'] {
  return (url) => promiseResolve(url.endsWith('/.all-contributorsrc') ? contributors() : repository())
}

describe('githubRepositoryFacts', () => {
  it("reads the stars, the licence and the contributors, with each answer's tag", async () => {
    const github = createFakeGithub()
    expect(await adapterOn(github.fetch).read(null)).toEqual({
      reading: { stars: 12, license: 'MIT', contributors: 4, tags: { repository: '"r12"', contributors: '"c4"' } },
      rateLimited: false,
    })
  })

  it('asks the repository and then its contributors file, as raw text', async () => {
    const github = createFakeGithub()
    await adapterOn(github.fetch).read(null)
    expect(github.requests.map(({ url, headers }) => [url, headers['Accept']])).toEqual([
      [`${GITHUB_API}/repos/acme/app`, 'application/vnd.github+json'],
      [`${GITHUB_API}/repos/acme/app/contents/.all-contributorsrc`, 'application/vnd.github.raw'],
    ])
  })

  it('asks with the tags of the previous reading and keeps its values where nothing changed', async () => {
    const github = createFakeGithub()
    const adapter = adapterOn(github.fetch)
    const first = await adapter.read(null)
    expect(await adapter.read(first.reading)).toEqual(first)
  })

  it('sends the previous tags as If-None-Match', async () => {
    const github = createFakeGithub()
    const adapter = adapterOn(github.fetch)
    await adapter.read((await adapter.read(null)).reading)
    expect(github.requests.slice(2).map(({ headers }) => headers['If-None-Match'])).toEqual(['"r12"', '"c4"'])
  })

  it('reads a change of one document and keeps the other', async () => {
    const github = createFakeGithub()
    const adapter = adapterOn(github.fetch)
    const first = await adapter.read(null)
    github.stars = 13
    expect((await adapter.read(first.reading)).reading).toEqual({
      ...first.reading,
      stars: 13,
      tags: { ...first.reading.tags, repository: '"r13"' },
    })
  })

  it('asks with the token where one is given', async () => {
    const github = createFakeGithub()
    await adapterOn(github.fetch, 'a-token').read(null)
    expect(github.requests.map(({ headers }) => headers['Authorization'])).toEqual(['Bearer a-token', 'Bearer a-token'])
  })

  it('asks without credentials where no token is given, naming itself as GitHub requires', async () => {
    const github = createFakeGithub()
    await adapterOn(github.fetch).read(null)
    expect(github.requests[0]?.headers).toEqual({
      Accept: 'application/vnd.github+json',
      'User-Agent': 'hyperfrontend-statistics',
      'X-GitHub-Api-Version': '2022-11-28',
    })
  })

  it('keeps the previous values where GitHub refuses the repository for its rate, without asking for the file', async () => {
    const github = createFakeGithub()
    github.mode = 'rate-limited'
    const previous = { stars: 3, license: 'MIT', contributors: 2, tags: { repository: null, contributors: null } }
    const read = await adapterOn(github.fetch).read(previous)
    expect({ read, requests: github.requests.length }).toEqual({ read: { reading: previous, rateLimited: true }, requests: 1 })
  })

  it('reads a refusal with 429 as one for its rate', async () => {
    const read = await adapterOn(
      answering(
        () => new Response('', { status: 429 }),
        () => new Response('', { status: 429 })
      )
    ).read(null)
    expect(read.rateLimited).toBe(true)
  })

  it('keeps the repository it read where GitHub refuses the file for its rate', async () => {
    let asked = 0
    const transport: FakeGithub['fetch'] = () =>
      promiseResolve(
        (asked += 1) === 1
          ? new Response(stringify({ stargazers_count: 5, license: null }), { status: 200 })
          : new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })
      )
    expect(await adapterOn(transport).read(null)).toEqual({
      reading: { stars: 5, license: '', contributors: null, tags: { repository: null, contributors: null } },
      rateLimited: true,
    })
  })

  it('fails as unavailable for a 403 that is no refusal for its rate', async () => {
    const adapter = adapterOn(
      answering(
        () => new Response('', { status: 403 }),
        () => new Response('', { status: 200 })
      )
    )
    await expect(adapter.read(null)).rejects.toThrow('GitHub answered 403 for /repos/acme/app')
  })

  it('keeps values of another shape as ones a badge draws as invalid', async () => {
    const adapter = adapterOn(
      answering(
        () => new Response(stringify({ stargazers_count: '12', license: { spdx_id: 7 } }), { status: 200 }),
        () => new Response(stringify({ contributors: 'four' }), { status: 200 })
      )
    )
    expect((await adapter.read(null)).reading).toEqual({
      stars: -1,
      license: '',
      contributors: -1,
      tags: { repository: null, contributors: null },
    })
  })

  it('reads a body that is no object as holding nothing in shape', async () => {
    const adapter = adapterOn(
      answering(
        () => new Response('null', { status: 200 }),
        () => new Response('7', { status: 200 })
      )
    )
    expect((await adapter.read(null)).reading).toEqual({
      stars: -1,
      license: '',
      contributors: -1,
      tags: { repository: null, contributors: null },
    })
  })
})
