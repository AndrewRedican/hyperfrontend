import type { BackupBench } from '../__test-utils__/backups'
import type { BackupStore } from './store'
import { utimesSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'
import { memoryStores } from '../__test-utils__/stores'

const DAY = 86400000
// note: The bench's clock stands at 2025-12-09T00:00:00.000Z.
const FIRST = '20251209000000000'
const SECOND = '20251210000000000'

/**
 * Runs a turn, then moves the clock on.
 *
 * @param bench - The backups under test, with their clock.
 * @param ms - How far the clock moves after the turn.
 * @returns A promise that settles once the turn has ended.
 */
async function turnThen(bench: BackupBench, ms: number): Promise<void> {
  await bench.turn()
  bench.clock.now += ms
}

describe('a backup turn’s retention', () => {
  const temp = useTempDir()

  it('deletes a set no rule keeps: its manifest, its objects and its marker', async () => {
    const bench = await backupBench({ root: temp.path, limits: { backupDays: 1, backupMonths: 0 } })
    await turnThen(bench, DAY)
    await bench.turn()
    expect(await bench.keys()).toEqual([`manifests/${SECOND}.json`, `sets/${SECOND}/forge.db`, `started/${SECOND}`])
  })

  it('keeps the sets the days and the months keep', async () => {
    const bench = await backupBench({ root: temp.path, limits: { backupDays: 2, backupMonths: 0 } })
    await turnThen(bench, DAY)
    await turnThen(bench, DAY)
    await bench.turn()
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([SECOND, '20251211000000000'])
  })

  it('writes two sets in one millisecond under ids a millisecond apart', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.turn()
    await bench.turn()
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([FIRST, '20251209000000001'])
  })

  it('writes a later id under a clock that was set back an hour', async () => {
    const bench = await backupBench({ root: temp.path })
    await turnThen(bench, -3600000)
    await bench.turn()
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([FIRST, '20251209000000001'])
  })

  it('deletes an incomplete set whose marker the store wrote more than 48 h ago, objects and marker', async () => {
    const bench = await backupBench({ root: temp.path })
    temp.writeTree({ 'backups/started/20251201000000000': '', 'backups/sets/20251201000000000/repositories/a.bundle': 'x' })
    utimesSync(temp.resolve('backups/started/20251201000000000'), new Date(bench.clock.now - 3 * DAY), new Date(bench.clock.now - 3 * DAY))
    await bench.turn()
    expect((await bench.keys()).filter((key) => key.includes('20251201000000000'))).toEqual([])
  })

  it('leaves an incomplete set whose marker is younger, whatever its id says', async () => {
    const bench = await backupBench({ root: temp.path })
    temp.writeTree({ 'backups/started/20201201000000000': '', 'backups/sets/20201201000000000/forge.db': 'x' })
    utimesSync(temp.resolve('backups/started/20201201000000000'), new Date(bench.clock.now - DAY), new Date(bench.clock.now - DAY))
    await bench.turn()
    expect((await bench.keys()).filter((key) => key.includes('20201201000000000'))).toEqual([
      'sets/20201201000000000/forge.db',
      'started/20201201000000000',
    ])
  })

  it('leaves a set whose manifest cannot be read, and reports it', async () => {
    const bench = await backupBench({ root: temp.path, limits: { backupDays: 1, backupMonths: 0 } })
    temp.writeTree({ 'backups/started/20201201000000000': '', 'backups/manifests/20201201000000000.json': '{' })
    utimesSync(temp.resolve('backups/started/20201201000000000'), new Date(0), new Date(0))
    await bench.turn()
    expect({ kept: (await bench.keys()).filter((key) => key.includes('20201201000000000')), codes: bench.codes() }).toEqual({
      kept: ['manifests/20201201000000000.json', 'started/20201201000000000'],
      codes: ['backup-manifest-invalid'],
    })
  })

  describe('when what follows the manifest fails', () => {
    const refusingDeletes = (inner: BackupStore): BackupStore => ({ ...inner, delete: () => Promise.reject(new Error('delete-denied')) })

    it('completes its turn when the store refuses a deletion', async () => {
      const bench = await backupBench({ root: temp.path, limits: { backupDays: 1, backupMonths: 0 }, store: refusingDeletes })
      await turnThen(bench, DAY)
      expect(await bench.turn()).toBeUndefined()
    })

    it('reports the retention it could not carry out, and keeps both sets', async () => {
      const bench = await backupBench({ root: temp.path, limits: { backupDays: 1, backupMonths: 0 }, store: refusingDeletes })
      await turnThen(bench, DAY)
      await bench.turn()
      expect({ sets: (await bench.manifests()).map((manifest) => manifest.set), codes: bench.codes() }).toEqual({
        sets: [FIRST, SECOND],
        codes: ['backup-retention-failed'],
      })
    })

    it('completes its set when the audit refuses its record, and reports it', async () => {
      const stores = memoryStores(() => 1765238400000)
      const audit = { ...stores.audit, append: () => Promise.reject(new Error('audit-down')) }
      const bench = await backupBench({
        root: temp.path,
        stores: { ...stores, audit, backup: async (target) => writeFileSync(target, 'database') },
      })
      await bench.turn()
      expect({ sets: (await bench.manifests()).map((manifest) => manifest.set), codes: bench.codes() }).toEqual({
        sets: [FIRST],
        codes: ['backup-audit-failed'],
      })
    })
  })

  it('deletes nothing when its own set failed', async () => {
    const bench = await backupBench({ root: temp.path, limits: { backupDays: 1, backupMonths: 0 }, minFreeBytes: 0 })
    await turnThen(bench, DAY)
    bench.runtime.git.close('a'.repeat(32))
    await bench.repository('widgets', 'b'.repeat(32))
    temp.write(`data/tmp/${'b'.repeat(32)}.bundle.lock`, '')
    bench.send(bench.directory('b'.repeat(32)), `${bench.commit('one')}:refs/heads/main`)
    await bench.turn().catch(() => undefined)
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([FIRST])
  })
})
