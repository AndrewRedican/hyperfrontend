import { describe, expect, it } from '@hyperfrontend/testing'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { LOGS_KEY, whileLogging } from './__test-utils__/log-service'
import { runStatistics } from './__test-utils__/run-statistics'

/**
 * Runs the service from its start to its stop.
 *
 * @param env - Where its lines go.
 * @returns The exit code.
 */
const runOnce = async (env: Record<string, string>): Promise<number> => (await runStatistics(createFakeNpm('2026-09-11'), { env })).stop()

describe("the service's lines", () => {
  it('go to the log service under its key, from its start to its stop', async () => {
    const shipped = await whileLogging((origin) => runOnce({ LOGS_ORIGIN: origin, LOGS_KEY }))
    expect({ key: shipped.keys[0], first: shipped.lines[0], last: shipped.lines.at(-1) }).toEqual({
      key: LOGS_KEY,
      first: expect.stringMatching(/^started port=\d+$/),
      last: 'stopped',
    })
  })

  it('go nowhere while the key is not set', async () => {
    expect(await whileLogging((origin) => runOnce({ LOGS_ORIGIN: origin, LOGS_KEY: '' }))).toEqual({ keys: [], lines: [] })
  })

  it('say once that the log service refuses its key', async () => {
    const written: string[] = []
    await whileLogging(async (origin) => {
      const service = await runStatistics(createFakeNpm('2026-09-11'), { env: { LOGS_ORIGIN: origin, LOGS_KEY } })
      await service.stop()
      written.push(...service.written)
    }, 401)
    expect(written.filter((line) => line.includes('code=lines-'))).toEqual([expect.stringContaining('status-401')])
  })
})
