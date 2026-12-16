import type { LineStore } from '@hyperfrontend/server/store'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { memoryLineStore } from '@hyperfrontend/server/store'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { NOW, refuseLogs, runLogs, SETTINGS } from './__test-utils__/run'

const DAY = 86400000
// why: a schedule's turn runs on the real clock, so the wait only ends a hang; a loaded machine takes several times an idle one's turn
const TURN_WAIT_MS = 10000

/**
 * Reads the status of the readiness probe of a run, and stops it.
 *
 * @param lines - The store it runs on.
 * @returns The status.
 */
const readyWith = async (lines: LineStore): Promise<number> => {
  const logs = await runLogs({ stores: { lines } })
  const { status } = await logs.send('/readyz')
  await logs.stop()
  return status
}

describe('defineLogs: start and stop', () => {
  it('refuses settings that are wrong', async () => {
    expect((await refuseLogs({ settings: { ...SETTINGS, tenant: '' } })).output).toContain(
      'Invalid logs settings:\n  - tenant must be 1 to 64 characters.'
    )
  })

  it('closes its store when it cannot listen', async () => {
    const first = await runLogs()
    let closed = false
    await refuseLogs({ env: { PORT: new URL(first.origin).port }, stores: { close: async () => void (closed = true) } })
    await first.stop()
    expect(closed).toBe(true)
  })

  it('stops cleanly and closes its store', async () => {
    let closed = false
    const logs = await runLogs({ stores: { close: async () => void (closed = true) } })
    expect({ code: await logs.stop(), closed }).toEqual({ code: 0, closed: true })
  })

  it('is ready once its store answers', async () => {
    expect(await readyWith(memoryLineStore())).toBe(200)
  })

  it('is not ready while its store does not answer', async () => {
    expect(await readyWith({ ...memoryLineStore(), query: async () => Promise.reject(createError('disk gone')) })).toBe(503)
  })
})

describe('defineLogs: keys', () => {
  it('boots before its keys are set', async () => {
    const logs = await runLogs({ env: { LOGS_KEY_STATISTICS: undefined, LOGS_KEY_SHIELD: '', LOGS_KEY_OPERATOR: undefined } })
    const { status } = await logs.send('/readyz')
    await logs.stop()
    expect(status).toBe(200)
  })

  it.each([undefined, ''])('refuses a writer whose key is %j', async (key) => {
    const logs = await runLogs({ env: { LOGS_KEY_STATISTICS: key } })
    const body = { schema: 1, lines: [{ at: NOW, line: 'x' }] }
    const { status } = await logs.send('/v1/lines', { method: 'POST', key: 'statistics', body })
    await logs.stop()
    expect(status).toBe(401)
  })
})

describe('defineLogs: the trim', () => {
  it('removes what is past its age and writes nothing of it', async () => {
    const lines = memoryLineStore()
    await lines.append('statistics', [
      { at: NOW - 8 * DAY, line: 'old' },
      { at: NOW - DAY, line: 'young' },
    ])
    const logs = await runLogs({ stores: { lines } })
    await waitUntil(async () => (await lines.query({ limit: 10 })).length === 1, { timeout: TURN_WAIT_MS })
    await logs.stop()
    expect(logs.written.filter((line) => line.startsWith('turn '))).toEqual([])
  })

  it('writes a trim that failed', async () => {
    const lines: LineStore = { ...memoryLineStore(), trim: async () => Promise.reject(createError('disk gone')) }
    const logs = await runLogs({ stores: { lines } })
    await waitUntil(() => logs.written.some((line) => line.startsWith('turn schedule=trim outcome=failed')), { timeout: TURN_WAIT_MS })
    expect(await logs.stop()).toBe(0)
  })
})
