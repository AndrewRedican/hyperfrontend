import type { Socket } from 'node:net'
import type { ServiceResponse, Step } from './contract'
import type { FailureEvent, ServiceEvent } from './events'
import type { RouteOptions } from './router'
import type { ServiceHandle, ServiceOptions } from './service'
import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { PassThrough, Readable, Transform, Writable, pipeline } from 'node:stream'
import { afterEach } from 'node:test'
import { describe, expect, it, sleep, waitFor, waitUntil } from '@hyperfrontend/testing'
import { route, router } from './router'
import { startService } from './service'

/** A service on a loopback port and what its sink received. */
interface Running {
  /** The handle `startService` resolved with. */
  readonly handle: ServiceHandle
  /** The port the operating system chose. */
  readonly port: number
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
  /** Lists the request events as path, status and outcome. */
  requests(): unknown[][]
  /** Lists the codes of the failure events. */
  failures(): string[]
}

/** A raw client socket and what it was sent. */
interface Client {
  /** The socket, already connected. */
  readonly socket: Socket
  /** When the socket connected, on the wall clock. */
  readonly opened: number
  /** When the socket closed, on the wall clock, or 0 while it is open. */
  closedAt: number
  /** Counts the bytes received. */
  received(): number
  /** Reads what was received as text, one character per byte. */
  text(): string
  /** Lists the status of every response head received, joined with commas. */
  statuses(): string
}

const KIB = 1024
const MIB = 1024 * KIB
const LIMITS = { headersTimeoutMs: 300, requestTimeoutMs: 900, writeIdleTimeoutMs: 400, graceMs: 300 }
const cleanups: (() => unknown)[] = []

/**
 * Starts a service on a loopback port with the short limits of this spec; it is closed after the test.
 *
 * @param steps - The pipeline to serve.
 * @param overrides - Options that differ from the short limits.
 * @returns The running service and the events it reported.
 */
const serve = async (steps: readonly Step[], overrides: Partial<ServiceOptions> = {}): Promise<Running> => {
  const events: ServiceEvent[] = []
  const handle = await startService(
    { steps, port: 0, host: '127.0.0.1', ...LIMITS, ...overrides },
    { report: (event) => void events.push(event) }
  )
  cleanups.push(() => handle.close())
  return {
    handle,
    port: handle.port,
    events,
    requests: () => events.flatMap((event) => (event.type === 'request' ? [[event.path ?? event.route, event.status, event.outcome]] : [])),
    failures: () => events.flatMap((event) => (event.type === 'failure' ? [event.code] : [])),
  }
}

/**
 * Serves one route under a router, at `POST /upload` or `GET /stream`.
 *
 * @param method - `POST` for the upload route, `GET` for the stream route.
 * @param handler - What answers the route.
 * @param options - The deadline and bounds the route sets.
 * @param overrides - Options of the service that differ from the short limits.
 * @returns The running service.
 */
const serveRoute = (
  method: 'GET' | 'POST',
  handler: Parameters<typeof route>[2],
  options: RouteOptions = {},
  overrides: Partial<ServiceOptions> = {}
): Promise<Running> => serve([router({ only: route(method, method === 'POST' ? '/upload' : '/stream', handler, options) })], overrides)

/**
 * Opens a raw client socket that gathers what it is sent, and writes everything the case sends in its first write; it is destroyed after the test.
 *
 * @param port - The port of the service.
 * @param send - What to write as soon as the socket is connected.
 * @returns The connected client.
 */
const open = (port: number, send?: string | Buffer): Promise<Client> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = []
    const socket = connect(port, '127.0.0.1', () => {
      if (send !== undefined) {
        socket.write(send)
      }
      resolve(client)
    })
    const client: Client = {
      socket,
      opened: Date.now(),
      closedAt: 0,
      received: () => chunks.reduce((total, chunk) => total + chunk.length, 0),
      text: () => Buffer.concat(chunks).toString('latin1'),
      statuses: () => [...client.text().matchAll(/HTTP\/1\.[01] (\d{3})/g)].map((match) => match[1]).join(','),
    }
    socket.on('data', (chunk: Buffer) => chunks.push(chunk))
    socket.on('close', () => void (client.closedAt = Date.now()))
    socket.on('error', () => undefined)
    cleanups.push(() => socket.destroy())
  })

/**
 * Waits for a condition without failing when it never holds, so that the assertion after it shows what was there instead.
 *
 * @param condition - What to wait for.
 * @param timeout - How long to wait at most, in milliseconds.
 * @returns A promise that resolves when the condition holds or the time is up.
 */
const settled = (condition: () => boolean, timeout = 5000): Promise<unknown> =>
  waitUntil(condition, { timeout, interval: 5 }).catch(() => undefined)

/**
 * Builds the head of a `POST /upload` with a declared length.
 *
 * @param length - The declared length.
 * @param extra - More header lines, each ending in CRLF.
 * @returns The head, ending in the blank line.
 */
const upload = (length: number, extra = ''): string =>
  `POST /upload HTTP/1.1\r\nHost: service.test\r\nContent-Length: ${length}\r\n${extra}\r\n`

/**
 * Builds a 200 whose body is a stream.
 *
 * @param body - The stream.
 * @returns The response.
 */
const streamed = (body: Readable): ServiceResponse => ({ status: 200, headers: {}, body })

/**
 * Builds a stream that never gives a byte; it carries its own error listener, as a stream that something else may fail must.
 *
 * @returns The stream.
 */
const stalled = (): PassThrough => new PassThrough().on('error', () => undefined)

/**
 * Picks the failure event of one code.
 *
 * @param service - The running service whose events are read.
 * @param code - The failure code looked for.
 * @returns Its method and its route or path.
 */
const placeOf = (service: Running, code: string): unknown => {
  const event = service.events.find((candidate): candidate is FailureEvent => candidate.type === 'failure' && candidate.code === code)
  return event === undefined ? null : { method: event.method, route: event.route, path: event.path }
}

afterEach(async () => {
  // how: client sockets were registered after their service, so they go first and the drain finds nothing open
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup()
  }
})

describe('a service on a real socket, its request bounds', () => {
  it('names the method and the path of a stalled body it answers 408 at the service ceiling', async () => {
    const service = await serve([
      (request) =>
        request.body.bytes().then(
          () => streamed(Readable.from([])),
          () => streamed(Readable.from([]))
        ),
    ])
    const client = await open(service.port, `${upload(100)}abc`)
    await settled(() => client.closedAt > 0 && service.requests().length === 1)
    expect({ statuses: client.statuses(), place: placeOf(service, 'request-timeout') }).toEqual({
      statuses: '408',
      place: { method: 'POST', route: null, path: '/upload' },
    })
  })

  it('lets a route with a higher ceiling outlive the service ceiling', async () => {
    const serviceCeiling = 200
    let entered = false
    const service = await serveRoute(
      'POST',
      async (request) => {
        entered = true
        return { status: 200, headers: {}, body: await request.body.bytes() }
      },
      { requestTimeoutMs: 20000 },
      { requestTimeoutMs: serviceCeiling }
    )
    const client = await open(service.port, `${upload(6)}abc`)
    await settled(() => entered)
    // how: the pause starts after the handler did, so on any machine the service ceiling has passed when the body ends, and the route's is fifty times further off than the pause is long
    await sleep(2 * serviceCeiling)
    client.socket.write('def')
    await settled(() => service.requests().length === 1 && client.statuses() !== '')
    expect({ statuses: client.statuses(), requests: service.requests() }).toEqual({ statuses: '200', requests: [['only', 200, 'sent']] })
  })

  it('cuts a route with a lower ceiling first, naming the route', async () => {
    const serviceCeiling = 5000
    const service = await serveRoute(
      'POST',
      (request) => request.body.bytes().then(() => streamed(Readable.from([]))),
      { requestTimeoutMs: 150 },
      { requestTimeoutMs: serviceCeiling }
    )
    const client = await open(service.port, `${upload(100)}abc`)
    await settled(() => client.closedAt > 0)
    expect({
      statuses: client.statuses(),
      early: client.closedAt - client.opened < serviceCeiling,
      place: placeOf(service, 'request-timeout'),
    }).toEqual({
      statuses: '408',
      early: true,
      place: { method: 'POST', route: 'only', path: null },
    })
  })

  it('cuts a body dripped one byte at a time at the ceiling, which a drip does not extend', async () => {
    const service = await serve([(request) => request.body.bytes().then(() => streamed(Readable.from([])))], { requestTimeoutMs: 1000 })
    const client = await open(service.port, `${upload(100)}a`)
    // how: the three drips take a sixteenth of the ceiling, so the client stops writing well before it and nothing it sends can meet the closed connection and draw a reset
    for (let drip = 0; drip < 3; drip += 1) {
      await sleep(20)
      client.socket.write('a')
    }
    await settled(() => client.closedAt > 0)
    expect({ statuses: client.statuses(), failures: service.failures() }).toEqual({ statuses: '408', failures: ['request-timeout'] })
  })

  it('answers 408 at the body idle bound to an upload that stops in the middle under a long ceiling', async () => {
    const bounds = { requestTimeoutMs: 20000, readIdleTimeoutMs: 200 }
    const service = await serveRoute('POST', (request) => request.body.bytes().then(() => streamed(Readable.from([]))), bounds)
    const client = await open(service.port, `${upload(100)}abc`)
    await settled(() => client.closedAt > 0)
    expect({
      statuses: client.statuses(),
      early: client.closedAt - client.opened < bounds.requestTimeoutMs,
      failures: service.failures(),
    }).toEqual({
      statuses: '408',
      early: true,
      failures: ['request-idle'],
    })
  })

  it('answers 503 stream-idle, not 408, to a body its reader stops taking while it feeds the returned stream', async () => {
    const service = await serveRoute(
      'POST',
      (request) => {
        const body = stalled()
        // how: a sink that never calls back stands for a child that stopped reading its input
        pipeline(request.body.stream(Number.POSITIVE_INFINITY), new Writable({ write: () => undefined }), () => undefined)
        return streamed(body)
      },
      { requestTimeoutMs: 20000, readIdleTimeoutMs: 20000, streamIdleTimeoutMs: 200 }
    )
    const client = await open(service.port, Buffer.concat([Buffer.from(upload(MIB)), Buffer.alloc(MIB, 0x61)]))
    await settled(() => client.closedAt > 0 && service.requests().length === 1)
    // why: most of the upload is still unread when the kernel answers and closes, so the close draws a reset, and Winsock throws away an answer the client has not read yet where Linux and macOS hand it over; what the kernel sent is read from its request event
    expect({ sent: service.requests().map(([, status]) => status), seen: client.statuses(), failures: service.failures() }).toEqual({
      sent: [503],
      seen: expect.stringMatching(process.platform === 'win32' ? /^(503)?$/ : /^503$/),
      failures: ['stream-idle'],
    })
  })

  it('cuts neither idle bound for a slow, steady upload into a stream returned at once', async () => {
    const service = await serveRoute(
      'POST',
      (request) => {
        let seen = 0
        const counter = new Transform({
          transform: (chunk: Buffer, _encoding, callback) => void ((seen += chunk.length), callback()),
          flush: (callback) => callback(null, `${seen}`),
        })
        return streamed(request.body.stream(Number.POSITIVE_INFINITY).pipe(counter))
      },
      { requestTimeoutMs: 20000, readIdleTimeoutMs: 500, streamIdleTimeoutMs: 500 }
    )
    const drips = 50
    const client = await open(service.port, `${upload(drips + 1)}a`)
    // how: a byte every 25 ms for 1250 ms, so the upload outlasts both bounds more than twice over while a gap would have to run twenty times late to reach either
    for (let drip = 0; drip < drips; drip += 1) {
      await sleep(25)
      client.socket.write('a')
    }
    await settled(() => service.requests().length === 1 && client.statuses() !== '')
    expect({
      statuses: client.statuses(),
      counted: client.text().endsWith(`\r\n${drips + 1}\r\n0\r\n\r\n`),
      failures: service.failures(),
    }).toEqual({
      statuses: '200',
      counted: true,
      failures: [],
    })
  })

  it.each([[KIB], [64 * KIB], [MIB]])(
    'answers 503 within two stream periods behind a stalled source, for a body of %p bytes sent whole and never read',
    async (size) => {
      const bounds = { requestTimeoutMs: 20000, streamIdleTimeoutMs: 300 }
      let entered = false
      const service = await serveRoute('POST', () => ((entered = true), streamed(stalled())), bounds)
      const yardstick = await serveRoute('POST', () => streamed(stalled()), bounds)
      const client = await open(service.port, Buffer.concat([Buffer.from(upload(size)), Buffer.alloc(size, 0x61)]))
      await settled(() => entered)
      // how: the two periods are counted on the kernel's own timer and not on the wall clock: a bodiless request under the same bounds is cut after exactly one period, and two of them run one after the other, the first sent after the upload's handler ran. A late machine delays both counts alike, so the upload is answered by the time the second one is, and an upload that took a third period would not be
      for (let period = 0; period < 2; period += 1) {
        const measure = await open(yardstick.port, upload(0))
        await settled(() => measure.statuses() !== '')
      }
      expect({ statuses: client.statuses(), failures: service.failures() }).toEqual({ statuses: '503', failures: ['stream-idle'] })
    }
  )

  it('sends no interim answer for an unread body of a client waiting for 100 Continue, and the body idle bound does not cut it', async () => {
    const service = await serveRoute('POST', () => streamed(stalled()), {
      requestTimeoutMs: 20000,
      readIdleTimeoutMs: 100,
      streamIdleTimeoutMs: 400,
    })
    const client = await open(service.port, upload(10, 'Expect: 100-continue\r\n'))
    await settled(() => client.closedAt > 0)
    expect({ statuses: client.statuses(), failures: service.failures() }).toEqual({ statuses: '503', failures: ['stream-idle'] })
  })
})

describe('a service on a real socket, the 417', () => {
  it('answers 417 to an expectation it does not know and closes the connection whose body has not arrived', async () => {
    const service = await serve([() => streamed(Readable.from(['unreached']))])
    // how: the head and part of the body go in one write and nothing follows, so the early answer is never met by a write of the client
    const client = await open(service.port, `${upload(100, 'Expect: bogus\r\n')}abc`)
    await settled(() => client.closedAt > 0 && service.requests().length === 1)
    expect({ statuses: client.statuses(), requests: service.requests(), text: client.text().endsWith('Expectation Failed') }).toEqual({
      statuses: '417',
      requests: [['/upload', 417, 'sent']],
      text: true,
    })
  })

  it('runs the steps for an unknown expectation over HTTP/1.0, which Node.js does not route through checkExpectation', async () => {
    const service = await serve([() => ({ status: 200, headers: {}, body: Buffer.from('ran') })])
    const client = await open(service.port, 'GET / HTTP/1.0\r\nHost: service.test\r\nExpect: bogus\r\n\r\n')
    await settled(() => client.closedAt > 0)
    expect(client.statuses()).toBe('200')
  })
})

describe('a service on a real socket, its stream bounds', () => {
  it('answers 503 to a source that gives no byte before the bound', async () => {
    const service = await serveRoute('GET', () => streamed(stalled()), { streamIdleTimeoutMs: 200 })
    const client = await open(service.port, 'GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    await settled(() => service.requests().length === 1 && client.statuses() !== '')
    expect({ statuses: client.statuses(), requests: service.requests(), failures: service.failures() }).toEqual({
      statuses: '503',
      requests: [['only', 503, 'sent']],
      failures: ['stream-idle'],
    })
  })

  it('cuts a source that stops after its first byte', async () => {
    const source = stalled()
    source.write('partial')
    const cutting = await serveRoute('GET', () => streamed(source), { streamIdleTimeoutMs: 200 })
    const client = await open(cutting.port, 'GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    await settled(() => client.closedAt > 0 && cutting.requests().length === 1)
    expect({ requests: cutting.requests(), failures: cutting.failures(), destroyed: source.destroyed }).toEqual({
      requests: [['only', 200, 'write-failed']],
      failures: ['stream-idle'],
      destroyed: true,
    })
  })

  it('does not cut a slow, steady reader under a short stream bound, since the writer waits for the client and not for the source', async () => {
    let left = 256
    const source = new Readable({ read: () => void source.push(left-- > 0 ? Buffer.alloc(65536, 0x62) : null) })
    const bounds = { streamIdleTimeoutMs: 150 }
    const service = await serveRoute('GET', () => streamed(source), bounds, { writeIdleTimeoutMs: 2000 })
    const client = await open(service.port)
    let slow = true
    client.socket.pause()
    // how: one listener for the whole case, so none is left behind to pause the socket again once the reader stops being slow
    client.socket.on('data', () => void (slow && client.socket.pause()))
    client.socket.write('GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    // how: the reader takes one chunk every 10 ms, so the writer waits on the client again and again for far longer than the stream bound, and a wait would have to run two hundred times late to reach the write bound
    const reading = setInterval(() => void client.socket.resume(), 10)
    cleanups.push(() => clearInterval(reading))
    await settled(() => client.received() > 0)
    // how: the pause starts with the first byte the client took, so five stream bounds have passed on the response itself when it is looked at midway
    await sleep(5 * bounds.streamIdleTimeoutMs)
    const midway = { failures: service.failures(), requests: service.requests(), partial: client.received() < 16 * MIB }
    slow = false
    clearInterval(reading)
    client.socket.resume()
    await settled(() => service.requests().length === 1, 20000)
    expect({ midway, requests: service.requests() }).toEqual({
      midway: { failures: [], requests: [], partial: true },
      requests: [['only', 200, 'sent']],
    })
  })

  it('answers 413 to a body reader whose cap fails the stream it feeds, the stream returned at once', async () => {
    const service = await serveRoute('POST', (request) => {
      const body = stalled()
      pipeline(request.body.stream(10), new PassThrough(), (error) => (error ? body.destroy(error) : body.end()))
      return streamed(body)
    })
    const client = await open(
      service.port,
      'POST /upload HTTP/1.1\r\nHost: service.test\r\nTransfer-Encoding: chunked\r\n\r\n14\r\n01234567890123456789\r\n'
    )
    await settled(() => client.closedAt > 0 && service.requests().length === 1)
    expect({ statuses: client.statuses(), requests: service.requests(), failures: service.failures() }).toEqual({
      statuses: '413',
      requests: [['only', 413, 'sent']],
      failures: [],
    })
  })
})

describe('a service on a real socket, a child that fails to spawn', () => {
  /**
   * Spawns a binary that does not exist and feeds a stream from it, the stream with no error listener of its own.
   *
   * @returns The stream.
   */
  const unguarded = (): PassThrough => {
    const child = spawn('a-binary-that-does-not-exist-anywhere', [], { stdio: ['ignore', 'pipe', 'ignore'] })
    const body = new PassThrough()
    child.once('error', (error) => body.destroy(error))
    return body
  }

  it.each([
    ['a sync handler', () => streamed(unguarded())],
    ['an async handler', async () => streamed(unguarded())],
  ])('answers 500 for %s that returns the unguarded stream, and the process lives', async (_kind, handler) => {
    const service = await serveRoute('GET', handler)
    const client = await open(service.port, 'GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    await settled(() => service.requests().length === 1 && client.statuses() !== '')
    expect({ statuses: client.statuses(), failures: service.failures() }).toEqual({ statuses: '500', failures: ['stream-failed'] })
  })

  it('answers 500 for a handler that guards its stream and then awaits a macrotask before returning', async () => {
    const service = await serveRoute('GET', async () => {
      const body = unguarded().on('error', () => undefined)
      await sleep(20)
      return streamed(body)
    })
    const client = await open(service.port, 'GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    await settled(() => service.requests().length === 1 && client.statuses() !== '')
    expect(client.statuses()).toBe('500')
  })
})

describe('a service on a real socket, its timers at close', () => {
  it('leaves no more timers behind after close() with a partial upload and a stalled stream in flight than before it started', async () => {
    const timers = (): number => process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length
    const before = timers()
    const events: ServiceEvent[] = []
    let entered = 0
    const handle = await startService(
      {
        steps: [
          router({
            upload: route('POST', '/upload', (request) => ((entered += 1), request.body.bytes().then(() => streamed(stalled())))),
            stream: route('GET', '/stream', () => ((entered += 1), streamed(stalled()))),
          }),
        ],
        port: 0,
        host: '127.0.0.1',
        graceMs: 100,
      },
      { report: (event) => void events.push(event) }
    )
    const uploading = await open(handle.port, `${upload(100)}abc`)
    const streaming = await open(handle.port, 'GET /stream HTTP/1.1\r\nHost: service.test\r\n\r\n')
    // how: a handler that ran has its request in flight, the ceiling and the idle bound of the upload and the stream bound of the other all armed
    await settled(() => entered === 2)
    await handle.close()
    uploading.socket.destroy()
    streaming.socket.destroy()
    // how: the count is read at once and again until it holds, so whatever the sockets still have to run gets its turns and a timer the service left behind fails the case
    await waitFor(() => expect(timers()).toBeLessThanOrEqual(before), { interval: 5 })
  })
})
