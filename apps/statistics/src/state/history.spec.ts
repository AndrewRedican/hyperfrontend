import type { History, PackageHistory } from '../collector/collect'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { addDays, daysBetween } from '../collector/dates'
import { TENANT } from './documents'
import { bounded, HISTORY, MAX_DAYS, readHistory, storeHistory } from './history'

const FEATURES = '@hyperfrontend/features'
const NEXUS = '@hyperfrontend/nexus'

/**
 * A package's history of every day from one to another, each counted as its day of the month.
 *
 * @param name - The package's full name.
 * @param created - Its first day.
 * @param frontier - Its last day.
 * @returns Every day between the two, counted.
 */
function packageHistory(name: string, created: string, frontier: string): PackageHistory {
  return { created, days: daysBetween(created, frontier).map((day) => ({ package: name, day, downloads: Number(day.slice(8, 10)) })) }
}

/**
 * A history of the packages given, collected at a frontier.
 *
 * @param frontier - The newest day.
 * @param collectedAt - When it was collected.
 * @param packages - Each package and its history.
 * @returns The history, its packages in the order given.
 */
function historyOf(frontier: string, collectedAt: string, packages: readonly [string, PackageHistory][]): History {
  return { frontier, collectedAt, packages: createMap(packages) }
}

/** A frontier ten years and one day after the day the longest history starts. */
const FRONTIER = addDays('2016-01-01', MAX_DAYS)

describe('bounded', () => {
  it("keeps a package's newest 3,650 days", () => {
    const long = historyOf(FRONTIER, 'now', [[FEATURES, packageHistory(FEATURES, '2016-01-01', FRONTIER)]])
    const days = bounded(long).packages.get(FEATURES)?.days ?? []
    expect({ count: days.length, first: days[0]?.day, last: days.at(-1)?.day }).toEqual({
      count: MAX_DAYS,
      first: addDays('2016-01-01', 1),
      last: FRONTIER,
    })
  })

  it('leaves a shorter history as it is', () => {
    const record = packageHistory(NEXUS, '2026-09-01', '2026-09-03')
    expect(bounded(historyOf('2026-09-03', 'now', [[NEXUS, record]])).packages.get(NEXUS)).toBe(record)
  })
})

describe('storeHistory', () => {
  it('writes a package of 3,650 days and one more under the bound of a document, and reads back 3,650', async () => {
    const metadata = memoryMetadataStore()
    const long = historyOf(FRONTIER, '2026-12-07T10:00:00.000Z', [[FEATURES, packageHistory(FEATURES, '2016-01-01', FRONTIER)]])
    await storeHistory(metadata, bounded(long), createMap())
    const read = await readHistory(metadata, [FEATURES], createMap())
    expect(read?.packages.get(FEATURES)?.days.length).toBe(MAX_DAYS)
  })

  it('writes the documents of the packages whose days changed, and none for a history it already holds', async () => {
    const metadata = memoryMetadataStore()
    const stored = createMap<string, string>()
    const first = historyOf('2026-09-03', 'first', [
      [FEATURES, packageHistory(FEATURES, '2026-09-01', '2026-09-03')],
      [NEXUS, packageHistory(NEXUS, '2026-09-02', '2026-09-03')],
    ])
    const next = historyOf('2026-09-04', 'next', [
      [FEATURES, packageHistory(FEATURES, '2026-09-01', '2026-09-04')],
      [NEXUS, packageHistory(NEXUS, '2026-09-02', '2026-09-03')],
    ])
    const written = [
      await storeHistory(metadata, first, stored),
      await storeHistory(metadata, first, stored),
      await storeHistory(metadata, next, stored),
    ]
    expect(written).toEqual([2, 0, 1])
  })
})

describe('readHistory', () => {
  it('answers null for a store that holds no history', async () => {
    expect(await readHistory(memoryMetadataStore(), [FEATURES], createMap())).toBeNull()
  })

  it('reads the tracked packages in their order, at the frontier of the newest document, leaving out any other', async () => {
    const metadata = memoryMetadataStore()
    await storeHistory(
      metadata,
      historyOf('2026-09-03', '2026-09-04T01:00:00.000Z', [[NEXUS, packageHistory(NEXUS, '2026-09-02', '2026-09-03')]]),
      createMap()
    )
    await storeHistory(
      metadata,
      historyOf('2026-09-04', '2026-09-05T01:00:00.000Z', [
        [FEATURES, packageHistory(FEATURES, '2026-09-04', '2026-09-04')],
        ['@hyperfrontend/retired', packageHistory('@hyperfrontend/retired', '2026-09-04', '2026-09-04')],
      ]),
      createMap()
    )
    const read = await readHistory(metadata, [NEXUS, FEATURES], createMap())
    expect({ frontier: read?.frontier, collectedAt: read?.collectedAt, packages: [...(read?.packages.keys() ?? [])] }).toEqual({
      frontier: '2026-09-04',
      collectedAt: '2026-09-05T01:00:00.000Z',
      packages: [NEXUS, FEATURES],
    })
  })

  it('takes the frontier of the newest document whichever order the store lists them in', async () => {
    const metadata = memoryMetadataStore()
    await storeHistory(
      metadata,
      historyOf('2026-09-04', '2026-09-05T01:00:00.000Z', [[NEXUS, packageHistory(NEXUS, '2026-09-04', '2026-09-04')]]),
      createMap()
    )
    await storeHistory(
      metadata,
      historyOf('2026-09-03', '2026-09-04T01:00:00.000Z', [[FEATURES, packageHistory(FEATURES, '2026-09-03', '2026-09-03')]]),
      createMap()
    )
    expect((await readHistory(metadata, [NEXUS, FEATURES], createMap()))?.frontier).toBe('2026-09-04')
  })

  it('reads a package back with its days as the collector holds them', async () => {
    const metadata = memoryMetadataStore()
    const record = packageHistory(NEXUS, '2026-09-02', '2026-09-03')
    await storeHistory(metadata, historyOf('2026-09-03', 'then', [[NEXUS, record]]), createMap())
    expect((await readHistory(metadata, [NEXUS], createMap()))?.packages.get(NEXUS)).toEqual(record)
  })

  it('remembers what it read, so the same history collected again writes nothing', async () => {
    const metadata = memoryMetadataStore()
    const held = historyOf('2026-09-03', 'then', [[NEXUS, packageHistory(NEXUS, '2026-09-02', '2026-09-03')]])
    await storeHistory(metadata, held, createMap())
    const stored = createMap<string, string>()
    await readHistory(metadata, [NEXUS], stored)
    expect(await storeHistory(metadata, held, stored)).toBe(0)
  })

  it('keeps each document in the history collection under the package name', async () => {
    const metadata = memoryMetadataStore()
    await storeHistory(metadata, historyOf('2026-09-03', 'then', [[NEXUS, packageHistory(NEXUS, '2026-09-03', '2026-09-03')]]), createMap())
    expect((await metadata.get(TENANT, HISTORY, NEXUS))?.value).toEqual({
      created: '2026-09-03',
      frontier: '2026-09-03',
      collectedAt: 'then',
      days: [{ day: '2026-09-03', downloads: 3 }],
    })
  })
})
