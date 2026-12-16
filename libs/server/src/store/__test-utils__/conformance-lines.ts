import type { LineQuery, LineSource, LineStore, LineTrim } from '../line-store'
import type { ConformanceApi, Harness } from './conformance-api'
import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { withStore } from './conformance-api'
import { codeOf } from './harness'

/** One case of a query: what it asks for, and the lines of the seeded store that answer it. */
interface QueryCase {
  /** What the case shows. */
  readonly name: string
  /** The query. */
  readonly query: LineQuery
  /** The lines expected, oldest first. */
  readonly lines: readonly string[]
}

/** One case of a trim: what it asks for, and what is left of the seeded store. */
interface TrimCase {
  /** What the case shows. */
  readonly name: string
  /** The trim. */
  readonly trim: LineTrim
  /** How many lines go. */
  readonly trimmed: number
  /** The lines left, oldest first. */
  readonly left: readonly string[]
}

const QUERIES: readonly QueryCase[] = [
  { name: 'every line, by time across writers', query: { limit: 10 }, lines: ['a1', 'b1', 'a2', 'b2 50%', 'a3 5_0', 'B4'] },
  { name: 'the newest of them, oldest first, past the limit', query: { limit: 2 }, lines: ['a3 5_0', 'B4'] },
  { name: 'a line written at since', query: { since: 300, limit: 10 }, lines: ['b2 50%', 'a3 5_0', 'B4'] },
  { name: 'no line written at until', query: { until: 300, limit: 10 }, lines: ['a1', 'b1', 'a2'] },
  { name: 'one writer', query: { source: 'alpha', limit: 10 }, lines: ['a1', 'a2', 'a3 5_0'] },
  { name: 'no line of a writer it never heard of', query: { source: 'gamma', limit: 10 }, lines: [] },
  { name: 'a percent sign as itself', query: { contains: '0%', limit: 10 }, lines: ['b2 50%'] },
  { name: 'a percent sign alone as itself', query: { contains: '%', limit: 10 }, lines: ['b2 50%'] },
  { name: 'an underscore as itself', query: { contains: '_', limit: 10 }, lines: ['a3 5_0'] },
  { name: 'text in its own case', query: { contains: 'B', limit: 10 }, lines: ['B4'] },
  { name: 'every line for an empty text', query: { contains: '', since: 400, limit: 10 }, lines: ['a3 5_0', 'B4'] },
  {
    name: 'every condition at once',
    query: { source: 'alpha', since: 100, until: 400, contains: 'a', limit: 1 },
    lines: ['a2'],
  },
]

const TRIMS: readonly TrimCase[] = [
  {
    name: 'nothing within the age and the count',
    trim: { olderThan: 99, most: 6, share: 0 },
    trimmed: 0,
    left: ['a1', 'b1', 'a2', 'b2 50%', 'a3 5_0', 'B4'],
  },
  { name: 'the lines older than the age', trim: { olderThan: 300, most: 6, share: 0 }, trimmed: 3, left: ['b2 50%', 'a3 5_0', 'B4'] },
  {
    name: 'the oldest lines of each writer beyond its share',
    trim: { olderThan: 0, most: 5, share: 1 },
    trimmed: 4,
    left: ['a3 5_0', 'B4'],
  },
  {
    name: 'by age first, so that a count the rest fits takes nothing',
    trim: { olderThan: 200, most: 4, share: 1 },
    trimmed: 2,
    left: ['a2', 'b2 50%', 'a3 5_0', 'B4'],
  },
  {
    name: 'nothing of writers within their share, even above the count',
    trim: { olderThan: 0, most: 1, share: 3 },
    trimmed: 0,
    left: ['a1', 'b1', 'a2', 'b2 50%', 'a3 5_0', 'B4'],
  },
  { name: 'everything for a share of nothing', trim: { olderThan: 0, most: 0, share: 0 }, trimmed: 6, left: [] },
]

/**
 * Fills a store with six lines of two writers, the later ones first, so that no case passes on the order of arrival.
 *
 * @param store - The store under test.
 */
async function seed(store: LineStore): Promise<void> {
  await store.append('beta', [
    { at: 300, line: 'b2 50%' },
    { at: 500, line: 'B4' },
    { at: 100, line: 'b1' },
  ])
  await store.append('alpha', [
    { at: 99, line: 'a1' },
    { at: 200, line: 'a2' },
    { at: 400, line: 'a3 5_0' },
  ])
}

/**
 * Reads the text of every line a store holds.
 *
 * @param store - The store under test.
 * @returns The texts, oldest first.
 */
async function held(store: LineStore): Promise<string[]> {
  return (await store.query({ limit: 10000 })).map(({ line }) => line)
}

/**
 * Registers the cases every store of lines passes.
 *
 * @param api - The test functions of the caller's runner.
 * @param harness - The implementation under test.
 *
 * @example Running the cases against the memory built-in
 * ```typescript
 * lineConformance({ describe, it, expect }, { label: 'memory', unitMs: 1, exact: true, open: async () => opened(memoryLineStore()) })
 * ```
 */
export function lineConformance(api: ConformanceApi, harness: Harness<LineStore>): void {
  const { describe, it, expect } = api
  const onSeeded = (name: string, body: (store: LineStore) => Promise<void>): void =>
    it(name, () =>
      withStore(harness, async ({ store }) => {
        await seed(store)
        await body(store)
      })
    )

  describe(`a ${harness.label} store of lines`, () => {
    it('answers a line as it was appended, with its writer', () =>
      withStore(harness, async ({ store }) => {
        await store.append('gateway', [{ at: 7, line: 'fatal cause="é"\tend' }])
        expect(await store.query({ limit: 1 })).toEqual([{ at: 7, source: 'gateway', line: 'fatal cause="é"\tend' }])
      }))

    it('keeps the order of arrival among lines of one time', () =>
      withStore(harness, async ({ store }) => {
        await store.append('gateway', [
          { at: 7, line: 'z' },
          { at: 7, line: 'a' },
        ])
        await store.append('gateway', [{ at: 7, line: 'm' }])
        expect(await held(store)).toEqual(['z', 'a', 'm'])
      }))

    it('keeps a line twice that was given twice', () =>
      withStore(harness, async ({ store }) => {
        await store.append('gateway', [{ at: 7, line: 'a' }])
        await store.append('gateway', [{ at: 7, line: 'a' }])
        expect(await held(store)).toEqual(['a', 'a'])
      }))

    it('takes an empty batch', () =>
      withStore(harness, async ({ store }) => {
        await store.append('gateway', [])
        expect(await store.sources()).toEqual([])
      }))

    it('keeps no line of a batch that holds a faulty one', () =>
      withStore(harness, async ({ store }) => {
        const code = await codeOf(
          store.append('gateway', [
            { at: 7, line: 'a' },
            { at: -1, line: 'b' },
          ])
        )
        expect({ code, held: await held(store) }).toEqual({ code: 'store-argument-invalid', held: [] })
      }))

    for (const { name, query, lines } of QUERIES) {
      onSeeded(`finds ${name}`, async (store) => expect((await store.query(query)).map(({ line }) => line)).toEqual(lines))
    }

    onSeeded('counts what it holds by writer', async (store) => {
      const expected: LineSource[] = [
        { source: 'alpha', lines: 3, oldest: 99, newest: 400 },
        { source: 'beta', lines: 3, oldest: 100, newest: 500 },
      ]
      expect(await store.sources()).toEqual(expected)
    })

    for (const { name, trim, trimmed, left } of TRIMS) {
      onSeeded(`trims ${name}`, async (store) => {
        const count = await store.trim(trim)
        expect({ count, left: await held(store) }).toEqual({ count: trimmed, left })
      })
    }

    onSeeded('leaves the lines of every other writer in place when one floods it', async (store) => {
      await store.append(
        'flood',
        arrayFrom({ length: 300 }, (_, index) => ({ at: 1000 + index, line: `f${index}` }))
      )
      await store.trim({ olderThan: 0, most: 100, share: 50 })
      expect((await store.sources()).map(({ source, lines, oldest }) => ({ source, lines, oldest }))).toEqual([
        { source: 'alpha', lines: 3, oldest: 99 },
        { source: 'beta', lines: 3, oldest: 100 },
        { source: 'flood', lines: 50, oldest: 1250 },
      ])
    })

    it('keeps the share of each writer when trims of many lines overlap', () =>
      withStore(harness, async ({ store }) => {
        for (const source of ['alpha', 'beta']) {
          await store.append(
            source,
            arrayFrom({ length: 2000 }, (_, at) => ({ at, line: 'a' }))
          )
        }
        const trim = { olderThan: 0, most: 1000, share: 700 }
        const counts = [store.trim(trim), store.trim(trim), store.trim(trim)]
        const trimmed = (await counts[0]) + (await counts[1]) + (await counts[2])
        expect({ trimmed, left: await store.sources() }).toEqual({
          trimmed: 2600,
          left: [
            { source: 'alpha', lines: 700, oldest: 1300, newest: 1999 },
            { source: 'beta', lines: 700, oldest: 1300, newest: 1999 },
          ],
        })
      }))

    it('cuts a share by arrival among lines of one time', () =>
      withStore(harness, async ({ store }) => {
        await store.append(
          'alpha',
          ['a', 'b', 'c', 'd'].map((line) => ({ at: 7, line }))
        )
        await store.trim({ olderThan: 0, most: 1, share: 2 })
        expect(await held(store)).toEqual(['c', 'd'])
      }))

    it('keeps half a character as U+FFFD and a whole one as it is, and finds either', () =>
      withStore(harness, async ({ store }) => {
        await store.append('alpha', [{ at: 7, line: 'a\ud83d b\u{1f600}' }])
        const found = await store.query({ contains: '\ud83d b\u{1f600}', limit: 1 })
        expect(found.map(({ line }) => line)).toEqual(['a\ufffd b\u{1f600}'])
      }))

    it('refuses a query and a trim outside their rules', () =>
      withStore(harness, async ({ store }) => {
        const codes = [await codeOf(store.query({ limit: 0 })), await codeOf(store.trim({ olderThan: -1, most: 1, share: 1 }))]
        expect(codes).toEqual(['store-argument-invalid', 'store-argument-invalid'])
      }))
  })
}
