import type { ShipLinesOptions } from './ship'
import { createServer } from 'node:http'
import { describe, expect, it } from '@hyperfrontend/testing'
import { addressPort, closeServer, listen } from '../listen'
import { formatEvent } from '../service/events'
import { KEY, ORIGIN, ship } from './__test-utils__/store-stand-in'
import { shipLines } from './ship'

const ORIGIN_LINE = '"origin" must be an http or https URL with no path, query or trailing slash.'
const KEY_LINE = '"key" must be 32 to 256 characters of A-Z, a-z, 0-9 and "+/=_-".'

/**
 * Reads the problems the options are refused with.
 *
 * @param options - What replaces the valid options.
 * @returns The lines of the error below its first, or the whole message of any other.
 */
const refused = (options: Readonly<Record<string, unknown>>): string[] => {
  try {
    shipLines({ origin: ORIGIN, key: KEY, ...options } as unknown as ShipLinesOptions)
  } catch (error) {
    const [head, ...lines] = (error as Error).message.split('\n  - ')
    return head === 'Invalid shipLines options:' ? lines : [head]
  }
  return []
}

describe('shipLines options', () => {
  it.each([
    ['an origin that is no text', { origin: 7 }, ORIGIN_LINE],
    ['an origin of another scheme', { origin: 'ftp://logs.example' }, ORIGIN_LINE],
    ['an origin with a path', { origin: 'http://logs.example/v1' }, ORIGIN_LINE],
    ['an origin with a trailing slash', { origin: 'http://logs.example/' }, ORIGIN_LINE],
    ['a key that is no text', { key: 7 }, KEY_LINE],
    ['a key that is too short', { key: 'k'.repeat(31) }, KEY_LINE],
    ['a key no header takes', { key: `${'k'.repeat(40)}\n` }, KEY_LINE],
    ['a key a line would escape', { key: `${'k'.repeat(40)}"` }, KEY_LINE],
    ['a transport that is no function', { fetch: 'fetch' }, '"fetch" must be a function.'],
    ['a report that is no function', { report: true }, '"report" must be a function.'],
    ['a wait of nothing', { waitMs: 0 }, '"waitMs" must be an integer between 1 and 60000.'],
    ['a deadline past a minute', { timeoutMs: 60001 }, '"timeoutMs" must be an integer between 1 and 60000.'],
    ['a queue of nothing', { mostPending: 0 }, '"mostPending" must be an integer between 1 and 100000.'],
    ['a flush of nothing', { flushMs: 0 }, '"flushMs" must be an integer between 1 and 60000.'],
    ['a member that is no option', { service: 'gateway' }, '"service" is not an option.'],
  ] as [string, Record<string, unknown>, string][])('refuses %s', (_name, options, line) => {
    expect(refused(options)).toEqual([line])
  })

  it('takes plain http to any host and needs nothing but the origin and the key', () => {
    expect(refused({})).toEqual([])
  })
})

describe('shipLines', () => {
  it('calls nobody before it has a line', async () => {
    const { calls, clock } = ship()
    await clock.run(60000)
    expect({ calls, timers: clock.pending() }).toEqual({ calls: [], timers: [] })
  })

  it('sends what a second gathered in one call, each line with the time it was written', async () => {
    const { sink, clock, calls } = ship()
    const at = clock.now()
    sink.write('started port=8080')
    clock.advance(400)
    sink.write('    at handle (file:///app/main.js:12:9)')
    await clock.run(600)
    const [{ url, call }] = calls
    expect({
      count: calls.length,
      url,
      method: call.method,
      redirect: call.redirect,
      headers: call.headers,
      body: JSON.parse(call.body),
    }).toEqual({
      count: 1,
      url: `${ORIGIN}/v1/lines`,
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', 'x-api-key': KEY },
      body: {
        schema: 1,
        lines: [
          { at, line: 'started port=8080' },
          { at: at + 400, line: '    at handle (file:///app/main.js:12:9)' },
        ],
      },
    })
  })

  it('waits again for the next line, and leaves no timer behind a delivery', async () => {
    const { sink, clock, carried } = ship({ waitMs: 50 })
    sink.write('a')
    await clock.run(50)
    const idle = clock.pending()
    sink.write('b')
    await clock.run(50)
    expect({ idle, carried: carried() }).toEqual({ idle: [], carried: [['a'], ['b']] })
  })

  it('sends full batches one after another and leaves the rest to its wait', async () => {
    const { sink, clock, carried } = ship()
    Array.from({ length: 1100 }, (_, index) => sink.write(`line ${index}`))
    await clock.run(1000)
    const first = carried().map((lines) => lines.length)
    await clock.run(1000)
    expect({ first, all: carried().map((lines) => lines.length) }).toEqual({ first: [500, 500], all: [500, 500, 100] })
  })

  it.each([
    ['cuts a line past 8192 characters', 'a'.repeat(9000), 'a'.repeat(8192)],
    ['keeps a line of 8192 characters', 'a'.repeat(8192), 'a'.repeat(8192)],
    ['cuts before a character it would halve', `${'a'.repeat(8191)}\u{1f600}b`, 'a'.repeat(8191)],
    ['keeps a character that ends at the cut', `${'a'.repeat(8190)}\u{1f600}b`, `${'a'.repeat(8190)}\u{1f600}`],
    ['puts a text of several lines on one', 'a\r\nb\nc\n', 'a  b c'],
    ['masks the key', `sent ${KEY} twice ${KEY}`, `sent ${'*'.repeat(32)} twice ${'*'.repeat(32)}`],
    ['masks a key the cut would leave part of', `${'a'.repeat(8180)}${KEY}`, `${'a'.repeat(8180)}${'*'.repeat(12)}`],
  ])('%s', async (_name, line, sent) => {
    const { sink, clock, carried } = ship()
    sink.write(line)
    await clock.run(1000)
    expect(carried()).toEqual([[sent]])
  })

  it('masks a base64 key as formatEvent writes it, bare or quoted', async () => {
    const key = 'q9n0Yk2v+3bTt/8Zr1XcM5fJ7hWdLs4uKa6ePiGo0QxNjVyBwRzE2HmCtUgDlF=='
    const { sink, clock, calls } = ship({ key })
    const event = { type: 'request', method: 'GET', route: null, path: `/a b/${key}`, status: 404, outcome: 'sent', durationMs: 1 } as const
    sink.write(formatEvent({ ...event, annotations: { bare: key.slice(0, -2), given: key } }))
    sink.write(formatEvent({ ...event, path: `/${key}`, annotations: {} }))
    await clock.run(1000)
    expect({ lines: calls.length, held: calls[0].call.body.includes(key) }).toEqual({ lines: 1, held: false })
  })

  it('sends an oversized line with its neighbours', async () => {
    const { sink, clock, carried } = ship()
    ;['a', 'b'.repeat(5000000), 'c'].forEach((line) => sink.write(line))
    await clock.run(1000)
    expect(carried().map((lines) => lines.map(({ length }) => length))).toEqual([[1, 8192, 1]])
  })

  it.each([
    ['nothing', ''],
    ['line breaks alone', '\r\n'],
    ['a value that is no text', 7 as unknown as string],
  ])('drops a line of %s', async (_name, line) => {
    const { sink, clock, calls } = ship()
    sink.write(line)
    await clock.run(1000)
    expect(calls).toEqual([])
  })

  it('holds no process open with its timers', () => {
    const held: boolean[] = []
    const timers: NodeJS.Timeout[] = []
    const sink = shipLines({
      origin: ORIGIN,
      key: KEY,
      fetch: async () => ({ status: 204 }),
      clock: {
        now: () => 0,
        setTimeout: (callback, ms) => {
          const timer = setTimeout(callback, ms)
          timers.push(timer)
          return timer
        },
        clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
      },
    })
    sink.write('a')
    held.push(...timers.map((timer) => timer.hasRef()))
    timers.forEach((timer) => clearTimeout(timer))
    expect(held).toEqual([false])
  })

  it('reaches a store over the global fetch and the system clock', async () => {
    const received: unknown[] = []
    const server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { lines: { line: string }[] }
        received.push({ url: request.url, key: request.headers['x-api-key'], lines: body.lines.map(({ line }) => line) })
        response.writeHead(204).end()
      })
    })
    await listen(server, 0, '127.0.0.1')
    const sink = shipLines({ origin: `http://127.0.0.1:${addressPort(server)}`, key: KEY, flushMs: 60000 })
    sink.write('stopped')
    await sink.flush()
    await closeServer(server)
    expect(received).toEqual([{ url: '/v1/lines', key: KEY, lines: ['stopped'] }])
  })

  it('follows no redirect, which would carry the key elsewhere', async () => {
    const asked: (string | undefined)[] = []
    const server = createServer((request, response) => {
      asked.push(request.url)
      request.resume()
      response.writeHead(307, { location: '/elsewhere' }).end('a body nobody reads')
    })
    await listen(server, 0, '127.0.0.1')
    const sink = shipLines({ origin: `http://127.0.0.1:${addressPort(server)}`, key: KEY, flushMs: 60000 })
    sink.write('stopped')
    await sink.flush()
    await closeServer(server)
    expect(asked).toEqual(['/v1/lines'])
  })
})
