import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { NOW, runLogs } from '../__test-utils__/run'

/**
 * Builds a batch as the kernel's shipper sends it.
 *
 * @param lines - What it carries, well formed or not.
 * @returns The body.
 */
const batch = (...lines: { at: unknown; line: unknown }[]) => ({ schema: 1, lines })

describe('the route lines are sent to', () => {
  let logs: Running

  before(async () => {
    logs = await runLogs()
  })

  after(async () => {
    await logs.stop()
  })

  it('keeps the lines under the name of the key they came with, whatever the body says', async () => {
    const body = {
      ...batch({ at: NOW - 2, line: 'started port=8080' }, { at: NOW - 1, line: 'stopped' }),
      service: 'shield',
      source: 'shield',
    }
    await logs.send('/v1/lines', { method: 'POST', key: 'statistics', body })
    expect(await logs.stores.lines.query({ contains: 'st', limit: 10 })).toEqual([
      { at: NOW - 2, source: 'statistics', line: 'started port=8080' },
      { at: NOW - 1, source: 'statistics', line: 'stopped' },
    ])
  })

  it('answers 204 once they are kept', async () => {
    expect((await logs.send('/v1/lines', { method: 'POST', key: 'shield', body: batch({ at: NOW, line: 'kept' }) })).status).toBe(204)
  })

  it('takes 500 lines in one call', async () => {
    const lines = Array.from({ length: 500 }, (_, index) => ({ at: NOW, line: `${index}` }))
    expect((await logs.send('/v1/lines', { method: 'POST', key: 'shield', body: batch(...lines) })).status).toBe(204)
  })

  it('takes a line from a clock ahead of its own as written now', async () => {
    await logs.send('/v1/lines', { method: 'POST', key: 'shield', body: batch({ at: NOW + 86400000, line: 'from tomorrow' }) })
    expect((await logs.stores.lines.query({ contains: 'from tomorrow', limit: 1 }))[0]?.at).toBe(NOW)
  })

  it('cuts a line at 8,192 characters', async () => {
    await logs.send('/v1/lines', { method: 'POST', key: 'shield', body: batch({ at: NOW, line: `long ${'x'.repeat(9000)}` }) })
    expect((await logs.stores.lines.query({ contains: 'long x', limit: 1 }))[0]?.line.length).toBe(8192)
  })

  it('refuses a caller without a key', async () => {
    expect((await logs.send('/v1/lines', { method: 'POST', body: batch({ at: NOW, line: 'x' }) })).status).toBe(401)
  })

  it('refuses lines from the operator', async () => {
    expect((await logs.send('/v1/lines', { method: 'POST', key: 'operator', body: batch({ at: NOW, line: 'x' }) })).status).toBe(403)
  })

  it('refuses a body past 256 KiB', async () => {
    const body = batch({ at: NOW, line: 'x'.repeat(262144) })
    expect((await logs.send('/v1/lines', { method: 'POST', key: 'shield', body })).status).toBe(413)
  })

  it.each([
    ['that is no object', null],
    ['of another schema', { schema: 2, lines: [{ at: NOW, line: 'x' }] }],
    ['without lines', { schema: 1 }],
    ['with no line', batch()],
    ['with 501 lines', batch(...Array.from({ length: 501 }, () => ({ at: NOW, line: 'x' })))],
    ['with a line that is no object', { schema: 1, lines: [null] }],
    ['with a line without a time', batch({ at: undefined, line: 'x' })],
    ['with a time that is no whole number', batch({ at: 1.5, line: 'x' })],
    ['with a time before the epoch', batch({ at: -1, line: 'x' })],
    ['with a line that is no text', batch({ at: NOW, line: 7 })],
  ])('refuses a batch %s', async (_name, body) => {
    expect((await logs.send('/v1/lines', { method: 'POST', key: 'statistics', body })).status).toBe(400)
  })
})

describe('the route lines are sent to: its limit', () => {
  it('refuses a writer past 120 calls a minute, and no other', async () => {
    const logs = await runLogs()
    const body = batch({ at: NOW, line: 'x' })
    const statuses: number[] = []
    for (let index = 0; index < 121; index += 1) {
      statuses.push((await logs.send('/v1/lines', { method: 'POST', key: 'statistics', body })).status)
    }
    statuses.push((await logs.send('/v1/lines', { method: 'POST', key: 'shield', body })).status)
    await logs.stop()
    expect(statuses.slice(119)).toEqual([204, 429, 204])
  })
})
