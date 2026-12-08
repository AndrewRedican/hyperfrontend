import type { RepositoryFacts, RepositoryRead } from './facts'
import type { RepositoryDocument } from './turn'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { TENANT } from '../state/documents'
import { pacedRequests } from '../upstream/paced'
import { NOTHING_READ } from './facts'
import { refreshRepository, REPOSITORY, REPOSITORY_ID, repositoryFactsFor } from './turn'

/** The time of the specs' turns. */
const NOW = dateParse('2026-12-07T10:00:00.000Z')

/** A reading of four contributors, twelve stars and the MIT licence. */
const READING = { stars: 12, license: 'MIT', contributors: 4, tags: { repository: '"r"', contributors: '"c"' } }

/**
 * An adapter that answers one reading whatever it is asked.
 *
 * @param read - What it answers.
 * @returns The adapter.
 */
function answering(read: RepositoryRead): RepositoryFacts {
  return { read: () => promiseResolve(read) }
}

describe('repositoryFactsFor', () => {
  it('reads a repository on GitHub through the GitHub adapter', async () => {
    const asked: string[] = []
    const adapterOf = repositoryFactsFor({ repository: 'https://github.com/acme/app', api: 'https://github.test', token: null })
    const paced = pacedRequests(
      (url) => promiseResolve(new Response(url.endsWith('rc') ? '{"contributors":[]}' : '{}', { status: 200 })),
      () => promiseResolve(),
      0,
      () => void asked.push('sent')
    )
    expect((await adapterOf(paced).read(null)).reading.contributors).toBe(0)
  })

  it('refuses a repository on a host no adapter is written for', () => {
    expect(() => repositoryFactsFor({ repository: 'https://gitlab.com/acme/app', api: 'https://gitlab.test', token: null })).toThrow(
      'no adapter reads the repository https://gitlab.com/acme/app'
    )
  })

  it('refuses an address that names no repository', () => {
    expect(() => repositoryFactsFor({ repository: 'not an address', api: 'https://github.test', token: null })).toThrow(
      'no adapter reads the repository not an address'
    )
  })
})

describe('refreshRepository', () => {
  it('writes the reading with when it was taken', async () => {
    const metadata = memoryMetadataStore()
    await refreshRepository(answering({ reading: READING, rateLimited: false }), metadata, null, NOW)
    expect((await metadata.get(TENANT, REPOSITORY, REPOSITORY_ID))?.value).toEqual({ ...READING, checkedAt: '2026-12-07T10:00:00.000Z' })
  })

  it('finds a first reading changed', async () => {
    const turn = await refreshRepository(answering({ reading: READING, rateLimited: false }), memoryMetadataStore(), null, NOW)
    expect(turn.found).toBe('changed')
  })

  it('finds the same values unchanged, whatever their tags', async () => {
    const held: RepositoryDocument = { ...READING, tags: { repository: null, contributors: null }, checkedAt: 'an hour ago' }
    const turn = await refreshRepository(answering({ reading: READING, rateLimited: false }), memoryMetadataStore(), held, NOW)
    expect(turn.found).toBe('unchanged')
  })

  it('finds a reading the host refused for its rate', async () => {
    const turn = await refreshRepository(answering({ reading: NOTHING_READ, rateLimited: true }), memoryMetadataStore(), null, NOW)
    expect(turn).toEqual({ found: 'rate-limited', document: { ...NOTHING_READ, checkedAt: '2026-12-07T10:00:00.000Z' } })
  })

  it('hands the adapter the values held, without when they were read', async () => {
    const asked: unknown[] = []
    const held: RepositoryDocument = { ...READING, checkedAt: 'an hour ago' }
    const adapter: RepositoryFacts = {
      read: (previous) => promiseResolve(void asked.push(previous)).then(() => ({ reading: READING, rateLimited: false })),
    }
    await refreshRepository(adapter, memoryMetadataStore(), held, NOW)
    expect(asked).toEqual([READING])
  })
})
