import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Records } from './records'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { openRecords } from './records'

// note: The digest of a deletion key a report is kept with: the specs here never delete by it.
const DIGEST = '0'.repeat(64)

const AT = 1796601600000
const TENANT = 'hyperfrontend'
const SATISFIED = { question: 'satisfaction', surface: null, stars: 5 } as const
const PROBLEM = { kind: 'problem', surface: '/docs', text: 'x', contact: 'a@example.org' } as const

/**
 * A source of random bytes that hands out the same bytes every time.
 *
 * @param byte - The value every byte it hands out holds.
 * @returns The source.
 */
const fixed = (byte: number) => (size: number) => new Uint8Array(size).fill(byte)

/**
 * Opens records on a memory store.
 *
 * @param store - The store; a fresh one when omitted.
 * @returns The records.
 */
const open = (store: MetadataStore = memoryMetadataStore()): Promise<Records> => openRecords({ store, tenant: TENANT })

/**
 * A signal that never aborts.
 *
 * @returns The signal.
 */
const going = (): AbortSignal => new AbortController().signal

/**
 * Lists the times of the ratings a window holds.
 *
 * @param records - The records holding the ratings.
 * @param since - The window's start.
 * @param until - The window's end.
 * @returns The times, oldest first.
 */
async function ratingTimes(records: Records, since: number, until: number): Promise<number[]> {
  const times: number[] = []
  await records.eachRating({ since, until }, (rating) => void times.push(rating.at))
  return times
}

describe('openRecords: counting', () => {
  it('counts what a store holds when it opens, across pages', async () => {
    const store = memoryMetadataStore()
    const first = await open(store)
    for (let index = 0; index < 205; index += 1) await first.addRating(SATISFIED, AT + index)
    await first.addReport(PROBLEM, AT, DIGEST)
    expect((await open(store)).held).toEqual({ ratings: 205, reports: 1 })
  })
})

describe('openRecords: windows', () => {
  it('visits the ratings of a window, its start included and its end left out', async () => {
    const records = await open()
    for (const at of [AT - 1, AT, AT + 1, AT + 2]) await records.addRating(SATISFIED, at)
    expect(await ratingTimes(records, AT, AT + 2)).toEqual([AT, AT + 1])
  })

  it('ends a walk when a visit answers false', async () => {
    const records = await open()
    for (const at of [AT, AT + 1, AT + 2]) await records.addRating(SATISFIED, at)
    const seen: number[] = []
    await records.eachRating({ since: 0, until: AT + 10 }, (rating) => seen.push(rating.at) < 2)
    expect(seen).toEqual([AT, AT + 1])
  })

  it('visits the reports of a window, new and unreviewed', async () => {
    const records = await open()
    await records.addReport(PROBLEM, AT, DIGEST)
    const seen: unknown[] = []
    await records.eachReport({ since: 0, until: AT + 1 }, (report) => void seen.push(report))
    expect(seen).toEqual([expect.objectContaining({ ...PROBLEM, at: AT, status: 'new', reviewedAt: null, keyDigest: DIGEST })])
  })
})

describe('openRecords: names', () => {
  it('names a record again when its first name is taken', async () => {
    const store = memoryMetadataStore()
    let calls = 0
    const records = await openRecords({ store, tenant: TENANT, random: (size) => fixed(calls++ < 2 ? 1 : 2)(size) })
    await records.addRating(SATISFIED, AT)
    expect((await records.addRating(SATISFIED, AT)).reference).toBe('fb-mxci7eo0-2222222222')
  })

  it('throws when two fresh names are both taken', async () => {
    const records = await openRecords({ store: memoryMetadataStore(), tenant: TENANT, random: fixed(1) })
    await records.addRating(SATISFIED, AT)
    await expect(records.addRating(SATISFIED, AT)).rejects.toThrow('two fresh names were both taken')
  })
})

describe('openRecords: one report', () => {
  it('finds a report by its id', async () => {
    const records = await open()
    const { id } = await records.addReport(PROBLEM, AT, DIGEST)
    expect(await records.report(id)).toMatchObject({ id, text: 'x' })
  })

  it('finds no report under an unknown id', async () => {
    expect(await (await open()).report('001796601600000-1111111111')).toBeNull()
  })

  it('sets a report status and when it was set', async () => {
    const records = await open()
    const { id } = await records.addReport(PROBLEM, AT, DIGEST)
    expect(await records.review(id, 'reviewed', AT + 5)).toMatchObject({ status: 'reviewed', reviewedAt: AT + 5 })
  })

  it('reviews no report under an unknown id', async () => {
    expect(await (await open()).review('001796601600000-1111111111', 'reviewed', AT)).toBeNull()
  })

  it('reviews nothing when the report changed between its read and its write', async () => {
    const store = memoryMetadataStore()
    const records = await openRecords({
      store: { ...store, put: async (...args) => (args[4] === null ? store.put(...args) : null) },
      tenant: TENANT,
    })
    const { id } = await records.addReport(PROBLEM, AT, DIGEST)
    expect(await records.review(id, 'reviewed', AT)).toBeNull()
  })

  it('removes a report and counts it gone', async () => {
    const records = await open()
    const { id } = await records.addReport(PROBLEM, AT, DIGEST)
    expect({ removed: await records.remove(id), held: records.held.reports }).toEqual({ removed: true, held: 0 })
  })

  it('removes no report under an unknown id', async () => {
    expect(await (await open()).remove('001796601600000-1111111111')).toBe(false)
  })

  it('counts nothing gone when the removal did not hold', async () => {
    const store = memoryMetadataStore()
    const records = await openRecords({ store: { ...store, delete: async () => false }, tenant: TENANT })
    const { id } = await records.addReport(PROBLEM, AT, DIGEST)
    expect({ removed: await records.remove(id), held: records.held.reports }).toEqual({ removed: false, held: 1 })
  })
})

describe('openRecords: trim', () => {
  /**
   * Opens records holding two ratings, two reports with a contact and one without, a day apart from AT on.
   *
   * @returns The records.
   */
  const filled = async (): Promise<Records> => {
    const records = await open()
    await records.addRating(SATISFIED, AT)
    await records.addRating(SATISFIED, AT + 2)
    await records.addReport(PROBLEM, AT, DIGEST)
    await records.addReport(PROBLEM, AT + 1, DIGEST)
    await records.addReport({ ...PROBLEM, contact: null }, AT + 1, DIGEST)
    await records.addReport(PROBLEM, AT + 2, DIGEST)
    return records
  }

  it('removes what is past its cutoff and the contacts past theirs', async () => {
    const records = await filled()
    expect(await records.trim({ ratings: AT + 1, reports: AT + 1, contacts: AT + 2 }, 100, going())).toEqual({
      ratings: 1,
      reports: 1,
      contacts: 1,
    })
  })

  it('keeps each report whose contact it removed', async () => {
    const records = await filled()
    await records.trim({ ratings: 0, reports: 0, contacts: AT + 2 }, 100, going())
    const contacts: (string | null)[] = []
    await records.eachReport({ since: 0, until: AT + 10 }, (report) => void contacts.push(report.contact))
    expect(contacts).toEqual([null, null, null, 'a@example.org'])
  })

  it('counts what it removed gone', async () => {
    const records = await filled()
    await records.trim({ ratings: AT + 1, reports: AT + 2, contacts: 0 }, 100, going())
    expect(records.held).toEqual({ ratings: 1, reports: 1 })
  })

  it('removes or changes at most so many records of each kind a call', async () => {
    const records = await filled()
    expect(await records.trim({ ratings: AT + 10, reports: AT + 2, contacts: AT + 10 }, 1, going())).toEqual({
      ratings: 1,
      reports: 1,
      contacts: 1,
    })
  })

  it('stops between two records once it is told to', async () => {
    const records = await filled()
    const told = new AbortController()
    told.abort()
    expect(await records.trim({ ratings: AT + 10, reports: AT + 10, contacts: AT + 10 }, 100, told.signal)).toEqual({
      ratings: 0,
      reports: 0,
      contacts: 0,
    })
  })

  it('leaves a record that changed since it was listed for the next trim', async () => {
    const store = memoryMetadataStore()
    const records = await openRecords({
      store: { ...store, delete: async () => false, put: async (...args) => (args[4] === null ? store.put(...args) : null) },
      tenant: TENANT,
    })
    await records.addRating(SATISFIED, AT)
    await records.addReport(PROBLEM, AT, DIGEST)
    expect(await records.trim({ ratings: AT + 1, reports: 0, contacts: AT + 1 }, 100, going())).toEqual({
      ratings: 0,
      reports: 0,
      contacts: 0,
    })
  })
})
