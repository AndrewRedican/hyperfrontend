import type { FactsDocument, FactsOptions } from './facts'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { TENANT } from '../state/documents'
import { pacedRequests } from '../upstream/paced'
import { FACTS, refreshFacts } from './facts'

const NEXUS = '@hyperfrontend/nexus'
const LATEST = 'https://registry.test/@hyperfrontend%2Fnexus/latest'
const PACKUMENT = 'https://registry.test/@hyperfrontend%2Fnexus'

/** The time of the specs' turns. */
const NOW = dateParse('2026-12-07T10:00:00.000Z')

/** The manifest npm writes for nexus 3.0.6. */
const MANIFEST = { name: NEXUS, version: '3.0.6', license: 'MIT', engines: { node: '>=18.0.0' }, sideEffects: false }

/** The packument's times: its creation, its last change and two versions. */
const TIMES = {
  created: '2026-01-01T00:00:00.000Z',
  modified: '2026-12-01T00:00:00.000Z',
  '3.0.5': '2026-11-20T08:00:00.000Z',
  '3.0.6': '2026-12-01T08:00:00.000Z',
}

/**
 * A JSON answer of npm.
 *
 * @param body - The body, written as JSON.
 * @param status - The status; 200 when omitted.
 * @returns The response.
 */
function json(body: unknown, status = 200): Response {
  return new Response(stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/**
 * Turn options on a registry that answers from a table, every other address 404.
 *
 * @param table - The answer of each address, made when it is asked.
 * @param held - The facts held before the turn.
 * @returns The options and every address asked, in order.
 */
function optionsOn(
  table: Readonly<Record<string, () => Promise<Response>>>,
  held = createMap<string, FactsDocument>()
): FactsOptions & { asked: string[] } {
  const asked: string[] = []
  const paced = pacedRequests(
    (url) => {
      asked.push(url)
      return table[url]?.() ?? promiseResolve(new Response('', { status: 404 }))
    },
    () => promiseResolve(),
    0,
    () => undefined
  )
  return { packages: [NEXUS], registry: 'https://registry.test', paced, metadata: memoryMetadataStore(), held, now: NOW, asked }
}

/** The facts of nexus 3.0.6 as a turn writes them. */
const FACTS_306: FactsDocument = {
  version: '3.0.6',
  license: 'MIT',
  node: '>=18.0.0',
  sideEffects: false,
  published: { '3.0.5': TIMES['3.0.5'], '3.0.6': TIMES['3.0.6'] },
  checkedAt: '2026-12-07T10:00:00.000Z',
}

describe('refreshFacts', () => {
  it("writes a new version's facts, with each version's time from the package's document", async () => {
    const options = optionsOn({ [LATEST]: () => promiseResolve(json(MANIFEST)), [PACKUMENT]: () => promiseResolve(json({ time: TIMES })) })
    await refreshFacts(options)
    expect((await options.metadata.get(TENANT, FACTS, NEXUS))?.value).toEqual(FACTS_306)
  })

  it('counts a new version as a change', async () => {
    const options = optionsOn({ [LATEST]: () => promiseResolve(json(MANIFEST)), [PACKUMENT]: () => promiseResolve(json({ time: TIMES })) })
    expect(await refreshFacts(options)).toEqual({ changed: 1, unknown: 0, failed: [] })
  })

  it('asks only for the newest manifest of a version whose time it holds, and counts no change', async () => {
    const options = optionsOn(
      { [LATEST]: () => promiseResolve(json(MANIFEST)) },
      createMap([[NEXUS, { ...FACTS_306, checkedAt: 'an hour ago' }]])
    )
    const turn = await refreshFacts(options)
    expect({ turn, asked: options.asked }).toEqual({ turn: { changed: 0, unknown: 0, failed: [] }, asked: [LATEST] })
  })

  it('keeps no facts of a package npm does not know', async () => {
    const options = optionsOn({})
    const turn = await refreshFacts(options)
    expect({ turn, held: options.held.size }).toEqual({ turn: { changed: 0, unknown: 1, failed: [] }, held: 0 })
  })

  it('keeps the facts held where npm answers a manifest that is no JSON object', async () => {
    const held = createMap([[NEXUS, FACTS_306]])
    const options = optionsOn({ [LATEST]: () => promiseResolve(json(['3.0.7'])) }, held)
    const turn = await refreshFacts(options)
    expect({ kinds: turn.failed.map((failure) => failure.kind), held: options.held.get(NEXUS) }).toEqual({
      kinds: ['malformed'],
      held: FACTS_306,
    })
  })

  it('names a manifest that is no JSON at all as malformed', async () => {
    const options = optionsOn({ [LATEST]: () => promiseResolve(new Response('<html>', { status: 200 })) })
    expect((await refreshFacts(options)).failed.map((failure) => failure.kind)).toEqual(['malformed'])
  })

  it('names any status but 200 and 404 as unavailable', async () => {
    const options = optionsOn({ [LATEST]: () => promiseResolve(new Response('down', { status: 503 })) })
    expect((await refreshFacts(options)).failed.map((failure) => failure.message)).toEqual([
      "npm's @hyperfrontend/nexus/latest answered 503",
    ])
  })

  it('keeps values of another shape as empty text, which a badge draws as invalid', async () => {
    const manifest = { version: 307, license: { type: 'MIT' }, engines: 'node', sideEffects: ['*.css'] }
    const options = optionsOn({ [LATEST]: () => promiseResolve(json(manifest)), [PACKUMENT]: () => promiseResolve(json({ time: TIMES })) })
    await refreshFacts(options)
    expect(options.held.get(NEXUS)).toEqual(expect.objectContaining({ version: '', license: '', node: '', sideEffects: true }))
  })

  it('reads a manifest without engines as one without a Node.js floor', async () => {
    const options = optionsOn({
      [LATEST]: () => promiseResolve(json({ ...MANIFEST, engines: undefined })),
      [PACKUMENT]: () => promiseResolve(json({ time: TIMES })),
    })
    await refreshFacts(options)
    expect(options.held.get(NEXUS)?.node).toBe('')
  })

  it('keeps no time where the package document has none, or holds none in shape', async () => {
    const published = []
    for (const time of [undefined, 'yesterday', { '3.0.6': 'yesterday', '3.0.5': 1 }]) {
      const options = optionsOn({ [LATEST]: () => promiseResolve(json(MANIFEST)), [PACKUMENT]: () => promiseResolve(json({ time })) })
      await refreshFacts(options)
      published.push(options.held.get(NEXUS)?.published)
    }
    expect(published).toEqual([{}, {}, {}])
  })

  it('keeps no time where npm no longer knows the package document', async () => {
    const options = optionsOn({ [LATEST]: () => promiseResolve(json(MANIFEST)) })
    await refreshFacts(options)
    expect(options.held.get(NEXUS)?.published).toEqual({})
  })

  it('names a request that never reached npm as unavailable', async () => {
    const options = optionsOn({ [LATEST]: () => promiseReject(createError('connection refused')) })
    expect((await refreshFacts(options)).failed.map((failure) => failure.kind)).toEqual(['unavailable'])
  })

  it('ends the turn on a wait a stop cut short', async () => {
    const options: FactsOptions = {
      ...optionsOn({}),
      packages: [NEXUS, '@hyperfrontend/features'],
      paced: pacedRequests(
        () => promiseResolve(new Response('', { status: 404 })),
        () => promiseReject(createError('the wait was aborted')),
        1000,
        () => undefined
      ),
    }
    await expect(refreshFacts(options)).rejects.toThrow('the wait was aborted')
  })
})
