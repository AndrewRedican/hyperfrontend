import type { BackupBench } from '../__test-utils__/backups'
import type { BackupStore } from './store'
import { createDeferred, describe, expect, it, waitFor } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'

// note: The bench's clock stands at 2025-12-09T00:00:00.000Z.
const FIRST = '20251209000000000'

/** A bench whose store holds back every manifest until the spec lets it through. */
interface HeldBench {
  /** The bench. */
  readonly bench: BackupBench
  /** Lets the manifests through. */
  readonly release: () => void
}

/**
 * Builds a bench whose turns stay unfinished until the spec says so: the store holds back each manifest.
 *
 * @param root - The spec's directory.
 * @returns The bench and the release of its manifests.
 */
async function heldBench(root: string): Promise<HeldBench> {
  const gate = createDeferred<void>()
  const bench = await backupBench({
    root,
    store: (inner): BackupStore => ({
      ...inner,
      put: async (key, object, signal) => {
        if (key.startsWith('manifests/')) await gate.promise
        await inner.put(key, object, signal)
      },
    }),
  })
  return { bench, release: () => gate.resolve() }
}

describe('a backup started by hand', () => {
  const temp = useTempDir()

  it('answers its set id before the set is written', async () => {
    const { bench, release } = await heldBench(temp.path)
    const started = { set: await bench.backups.start(), manifests: (await bench.manifests()).length }
    release()
    expect(started).toEqual({ set: FIRST, manifests: 0 })
  })

  it('writes its set', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.backups.start()
    await waitFor(() => expect(bench.backups.last()).toEqual(expect.objectContaining({ set: FIRST, error: null })))
  })

  it('answers null while a turn runs', async () => {
    const { bench, release } = await heldBench(temp.path)
    await bench.backups.start()
    const second = await bench.backups.start()
    release()
    expect(second).toBeNull()
  })

  it('reports a turn that then fails', async () => {
    const bench = await backupBench({ root: temp.path, minFreeBytes: Number.MAX_SAFE_INTEGER })
    await bench.backups.start()
    await waitFor(() => expect(bench.codes()).toEqual(['backup-failed']))
  })

  it('makes a turn of the schedule wait, which then writes a set of its own', async () => {
    const { bench, release } = await heldBench(temp.path)
    await bench.backups.start()
    const turn = bench.turn()
    release()
    await turn
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([FIRST, '20251209000000001'])
  })

  describe('whose store cannot be listed', () => {
    const refusing = (inner: BackupStore): BackupStore => ({ ...inner, list: () => Promise.reject(new Error('store-down')) })

    it('records the turn with no set and the store’s refusal', async () => {
      const bench = await backupBench({ root: temp.path, store: refusing })
      await bench.backups.start().catch(() => undefined)
      expect(bench.backups.last()).toEqual({ set: null, startedAt: 1765238400000, endedAt: 1765238400000, error: 'store-down' })
    })

    it('reports the turn as failed', async () => {
      const bench = await backupBench({ root: temp.path, store: refusing })
      await bench.backups.start().catch(() => undefined)
      await waitFor(() => expect(bench.codes()).toEqual(['backup-failed']))
    })
  })

  it('rejects when the store cannot be listed, and lets the next turn start', async () => {
    let failing = true
    const bench = await backupBench({
      root: temp.path,
      store: (inner): BackupStore => ({
        ...inner,
        list: (prefix, after, signal) => (failing ? Promise.reject(new Error('store-down')) : inner.list(prefix, after, signal)),
      }),
    })
    const refused = await bench.backups.start().catch((error: Error) => error.message)
    failing = false
    expect({ refused, next: await bench.backups.start() }).toEqual({ refused: 'store-down', next: FIRST })
  })
})
