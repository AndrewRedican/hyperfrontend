import type { Answer, Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GRAPH, NOW } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { faultyMetadata } from '../__test-utils__/stores'

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

/**
 * Builds the answer of a write that was taken.
 *
 * @param applied - Whether it changed anything.
 * @returns The status and the body.
 */
function taken(applied: boolean): unknown {
  return { status: 200, body: { schema: 1, applied, conflicts: [] } }
}

/**
 * Builds a graph document that says which run wrote it.
 *
 * @param writer - A name of the writer, kept in the body.
 * @returns The document.
 */
function graphBy(writer: string): typeof GRAPH {
  return { ...GRAPH, body: { writer } }
}

describe('the graph (W7, R10)', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  /**
   * Reads the graph the service holds.
   *
   * @returns What the service answered.
   */
  async function read(): Promise<Answer> {
    return service.send('GET', `/v1/${TENANT}/graph`)
  }

  it('answers 404 before any graph is written', async () => {
    expect((await read()).status).toBe(404)
  })

  it('answers 409 attempt-unknown for an attempt that was not opened', async () => {
    expect(seen(await service.session({ kind: 'main', run: '800' }).graph(GRAPH))).toEqual({
      status: 409,
      body: { schema: 1, code: 'attempt-unknown', member: null },
    })
  })

  it('refuses a graph that fails its check', async () => {
    const session = service.session({ kind: 'main', run: '801' })
    await session.open()
    expect(seen(await session.graph({ ...GRAPH, commit: 'main' }))).toEqual({
      status: 422,
      body: { schema: 1, code: 'invalid', member: 'commit' },
    })
  })

  describe('in order of the runs', () => {
    it('stores the first graph', async () => {
      const session = service.session({ kind: 'main', run: '810' })
      await session.open()
      await session.graph(graphBy('810'))
      expect((await read()).body).toEqual(graphBy('810'))
    })

    it('changes nothing when the attempt that wrote it sends it again', async () => {
      expect(seen(await service.session({ kind: 'main', run: '810' }).graph(graphBy('810')))).toEqual(taken(false))
    })

    it('answers 409 graph-differs to another graph from the attempt that wrote it', async () => {
      expect(seen(await service.session({ kind: 'main', run: '810' }).graph(graphBy('other')))).toEqual({
        status: 409,
        body: { schema: 1, code: 'graph-differs', member: null },
      })
    })

    it('replaces it with the graph of a run heard of later', async () => {
      service.clock.now = NOW + 1000
      const session = service.session({ kind: 'main', run: '811' })
      await session.open()
      expect(seen(await session.graph(graphBy('811')))).toEqual(taken(true))
    })

    it('keeps it against the graph of a run heard of earlier, whatever its body says', async () => {
      const older = service.session({ kind: 'main', run: '810', attempt: 2 })
      await older.open()
      expect(seen(await older.graph({ ...graphBy('810-2'), generatedAt: NOW + 2000 }))).toEqual(taken(false))
    })

    it('replaces it with the graph of the same run at a higher attempt', async () => {
      const session = service.session({ kind: 'main', run: '811', attempt: 2 })
      await session.open()
      await session.graph(graphBy('811-2'))
      expect((await read()).body).toEqual(graphBy('811-2'))
    })

    it('keeps it against the graph of the same run at a lower attempt', async () => {
      expect(seen(await service.session({ kind: 'main', run: '811' }).graph(graphBy('811')))).toEqual(taken(false))
    })

    it('keeps it against a graph from an attempt above the first of a host that does not number its tries', async () => {
      service.clock.now = NOW + 3000
      await service.session({ kind: 'main', run: '812', host: 'loose' }).open()
      const second = service.session({ kind: 'main', run: '812', host: 'loose', attempt: 2 })
      await second.open()
      expect(seen(await second.graph(graphBy('812-2')))).toEqual(taken(false))
    })

    it('replaces it with the graph of the first attempt of a host that does not number its tries', async () => {
      expect(seen(await service.session({ kind: 'main', run: '812', host: 'loose' }).graph(graphBy('812')))).toEqual(taken(true))
    })
  })
})

describe('the graph on a store that bounds its documents', () => {
  let service: Running

  before(async () => {
    service = await runRunState({ stores: { metadata: memoryMetadataStore({ maxDocumentBytes: 4096 }) } })
  })

  after(async () => {
    await service.stop()
  })

  it('answers 413 too-large to a graph that fits its bound but not the store with its writer', async () => {
    const session = service.session({ kind: 'main', run: '820' })
    await session.open()
    expect(seen(await session.graph({ ...GRAPH, body: { padding: 'x'.repeat(4000) } }))).toEqual({
      status: 413,
      body: { schema: 1, code: 'too-large', member: null },
    })
  })
})

describe('the graph on a store that fails', () => {
  let service: Running

  before(async () => {
    const metadata = faultyMetadata(memoryMetadataStore(), { put: (collection) => (collection === 'graph' ? 'fail' : undefined) })
    service = await runRunState({ stores: { metadata } })
  })

  after(async () => {
    await service.stop()
  })

  it('answers 500 when the graph cannot be written', async () => {
    const session = service.session({ kind: 'main', run: '830' })
    await session.open()
    expect((await session.graph(GRAPH)).status).toBe(500)
  })
})
