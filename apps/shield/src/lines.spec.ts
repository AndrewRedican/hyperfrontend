import { describe, expect, it } from '@hyperfrontend/testing'
import { LOGS_KEY, whileLogging } from './__test-utils__/log-service'
import { runShield } from './__test-utils__/run'
import { withoutUnchangedLists } from './lines'

/**
 * Runs the service from its start to its stop.
 *
 * @param env - Where its lines go.
 * @returns The exit code.
 */
const runOnce = async (env: Record<string, string>): Promise<number> => (await runShield({ env })).stop()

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
      const service = await runShield({ env: { LOGS_ORIGIN: origin, LOGS_KEY } })
      await service.stop()
      written.push(...service.written)
    }, 401)
    expect(written.filter((line) => line.includes('code=lines-'))).toEqual([expect.stringContaining('status-401')])
  })

  it('leave out the polls of a consumer that holds the list, which are still written', async () => {
    const written: string[] = []
    const { lines } = await whileLogging(async (origin) => {
      const shield = await runShield({ env: { LOGS_ORIGIN: origin, LOGS_KEY } })
      const held = (await shield.send('/v1/exclusions', { key: 'statistics' })).headers.get('etag') as string
      await shield.send('/v1/exclusions', { key: 'statistics', headers: { 'If-None-Match': held } })
      await shield.stop()
      written.push(...shield.written)
    })
    const statuses = (all: readonly string[]): (string | undefined)[] =>
      all.filter((line) => line.startsWith('request ')).map((line) => / status=(\d+) /.exec(line)?.[1])
    expect({ shipped: statuses(lines), written: statuses(written) }).toEqual({ shipped: ['200'], written: ['200', '304'] })
  })

  it('have no sink to leave anything out of where there is none', () => {
    expect(withoutUnchangedLists(null)).toBeNull()
  })
})
