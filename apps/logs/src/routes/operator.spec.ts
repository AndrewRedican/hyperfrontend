import type { BaseContext, ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { NOW, runLogs } from '../__test-utils__/run'
import { loopbackOnly } from './operator'

describe('the routes the operator reads', () => {
  let logs: Running

  before(async () => {
    logs = await runLogs()
    await logs.stores.lines.append('statistics', [
      { at: NOW - 3000, line: 'request method=GET route=downloads status=200' },
      { at: NOW - 1000, line: 'request method=GET route=downloads status=500' },
    ])
    await logs.stores.lines.append('shield', [{ at: NOW - 2000, line: 'request method=POST route=report status=500' }])
  })

  after(async () => {
    await logs.stop()
  })

  it('answers the lines of every writer, oldest first', async () => {
    const answer = await logs.send('/v1/lines', { key: 'operator' })
    expect((answer.body as { lines: { at: number; source: string }[] }).lines.map(({ at, source }) => [NOW - at, source])).toEqual([
      [3000, 'statistics'],
      [2000, 'shield'],
      [1000, 'statistics'],
    ])
  })

  it('answers the newest of the lines that match every part of the query', async () => {
    const query = `since=${NOW - 2500}&until=${NOW}&service=statistics&contains=status%3D5&limit=1`
    expect((await logs.send(`/v1/lines?${query}`, { key: 'operator' })).body).toEqual({
      schema: 1,
      lines: [{ at: NOW - 1000, source: 'statistics', line: 'request method=GET route=downloads status=500' }],
    })
  })

  it('answers what is held of each writer', async () => {
    const { sources } = (await logs.send('/v1/sources', { key: 'operator' })).body as { sources: { source: string }[] }
    expect([...sources].sort((left, right) => (left.source < right.source ? -1 : 1))).toEqual([
      { source: 'shield', lines: 1, oldest: NOW - 2000, newest: NOW - 2000 },
      { source: 'statistics', lines: 2, oldest: NOW - 3000, newest: NOW - 1000 },
    ])
  })

  it.each([
    ['a time that is no number', 'since=yesterday'],
    ['a time longer than any', `until=${'9'.repeat(16)}`],
    ['a service no key could name', 'service=Run%20State'],
    ['no limit at all', 'limit=0'],
    ['a limit past 2,000', 'limit=2001'],
    ['a text past 200 characters', `contains=${'x'.repeat(201)}`],
  ])('refuses a query with %s', async (_name, query) => {
    expect((await logs.send(`/v1/lines?${query}`, { key: 'operator' })).status).toBe(400)
  })

  it.each(['/v1/lines', '/v1/sources'])('refuses a writer that reads %s', async (path) => {
    expect((await logs.send(path, { key: 'statistics' })).status).toBe(403)
  })

  it.each(['/v1/lines', '/v1/sources'])('refuses a caller without a key that reads %s', async (path) => {
    expect((await logs.send(path)).status).toBe(401)
  })
})

describe('loopbackOnly', () => {
  /**
   * Asks the step for a caller's way through.
   *
   * @param address - The caller's address.
   * @returns The status of the answer, or the code it was refused with.
   */
  const ask = async (address: string): Promise<unknown> => {
    try {
      const passed: ServiceResponse = { status: 200, headers: {}, body: null }
      return (await loopbackOnly({} as ServiceRequest, { client: { address } } as BaseContext, async () => passed)).status
    } catch (error) {
      return (error as { code: string }).code
    }
  }

  it.each(['127.0.0.1', '127.8.8.8', '::1', '::ffff:127.0.0.1'])('lets %s through', async (address) => {
    expect(await ask(address)).toBe(200)
  })

  it.each(['10.0.0.1', 'fd12:3456::1', '::ffff:10.0.0.1', '203.0.113.7', ''])('refuses %j', async (address) => {
    expect(await ask(address)).toBe('loopback-only')
  })
})
