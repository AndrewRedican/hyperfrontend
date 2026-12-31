import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer, request } from 'node:http'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearInterval, setInterval } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { abandon, breakReporter, relay, streamInto, toSite } from './preview-servers'

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('@hyperfrontend/logging', () => ({ logger: { warn } }))

/** An answer that starts a dev server's reply and then hangs up on the browser part of the way through its promised body. */
const CUT_OFF = 'HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 100\r\n\r\nhello'

/** An answer whose chunked body cannot be read: the browser has its status and headers when the bytes stop making sense. */
const UNREADABLE = 'HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ntransfer-encoding: chunked\r\n\r\n5\r\nhello\r\nZZZ\r\n'

/** Servers a test started, closed after it. */
const servers: Server[] = []

afterEach(() => {
  warn.mockReset()
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
})

/**
 * Start a loopback server for one test.
 *
 * @param handler - What answers its requests
 * @returns The port it listens on
 */
function serve(handler: (asked: IncomingMessage, answer: ServerResponse) => void): Promise<number> {
  return createPromise((done) => {
    const server = createServer(handler)
    servers.push(server)
    server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port))
  })
}

/**
 * Start a dev server stand-in that writes the given bytes as its answer and hangs up shortly after.
 *
 * @param bytes - The raw answer
 * @returns The port it listens on
 */
function rawUpstream(bytes: string): Promise<number> {
  return serve((_asked, answer) => {
    answer.socket?.end(bytes)
  })
}

/** What arrived for a request. */
interface Outcome {
  /** The status, once one arrived. */
  status: number | undefined
  /** The body that arrived. */
  body: string
  /** Whether the request or its answer failed instead of ending. */
  failed: boolean
}

/**
 * Ask a port for a path as a browser would.
 *
 * @param port - The port asked
 * @param path - The path asked for
 * @returns What arrived
 */
function ask(port: number, path = '/'): Promise<Outcome> {
  return createPromise((done) => {
    let status: number | undefined
    let body = ''
    const asked = request({ host: '127.0.0.1', port, path }, (answer) => {
      status = answer.statusCode
      answer.setEncoding('utf8')
      answer.on('data', (chunk: string) => (body += chunk))
      answer.on('end', () => done({ status, body, failed: false }))
      answer.on('error', () => done({ status, body, failed: true }))
    })
    asked.on('error', () => done({ status, body, failed: true }))
    asked.end()
  })
}

/**
 * Start the dev server's reply through a front server, then leave as a browser does once the first bytes arrive.
 *
 * @returns Once the dev server's reply has been stopped
 */
async function leaveMidAnswer(): Promise<void> {
  let stopped: () => void = () => undefined
  const upstreamStopped = createPromise<void>((done) => (stopped = done))
  const upstream = await serve((_asked, answer) => {
    answer.writeHead(200, { 'content-type': 'text/plain' })
    answer.write('first')
    const more = setInterval(() => answer.write('more'), 10)
    answer.on('close', () => {
      clearInterval(more)
      stopped()
    })
  })
  const front = await serve(toSite(upstream))
  const asked = request({ host: '127.0.0.1', port: front, path: '/' }, (answer) => answer.once('data', () => asked.destroy()))
  asked.on('error', () => undefined)
  asked.end()
  await upstreamStopped
}

describe('abandon', () => {
  it('answers 502 with the reason while nothing is sent', async () => {
    const port = await serve((_asked, answer) => abandon(answer, 'The site is still starting.'))
    expect(await ask(port)).toEqual({ status: 502, body: 'The site is still starting.', failed: false })
  })

  it('cuts the connection once the answer has begun', async () => {
    const port = await serve((_asked, answer) => {
      answer.writeHead(200).write('part')
      abandon(answer, 'unused')
    })
    expect(await ask(port)).toMatchObject({ failed: true })
  })
})

describe('breakReporter', () => {
  it('says only the first cause of a break', () => {
    const report = breakReporter('/docs/')
    report(createError('Parse Error'))
    report(createError('aborted'))
    expect(warn.mock.calls).toEqual([['⚠️  /docs/ broke off: Parse Error']])
  })
})

describe('streamInto', () => {
  it('reports a body that fails', async () => {
    const report = vi.fn()
    const port = await serve((_asked, answer) => {
      answer.writeHead(200)
      streamInto(
        new Readable({
          read() {
            this.destroy(createError('disk'))
          },
        }),
        answer,
        report
      )
    })
    await ask(port)
    await vi.waitFor(() => expect(report.mock.calls).toEqual([[expect.objectContaining({ message: 'disk' })]]))
  })
})

describe('toSite', () => {
  it("passes the dev server's answer on", async () => {
    const upstream = await serve((_asked, answer) => answer.writeHead(201, { 'content-type': 'text/plain' }).end('page'))
    expect(await ask(await serve(toSite(upstream)))).toEqual({ status: 201, body: 'page', failed: false })
  })

  it('answers 502 while the dev server is not listening', async () => {
    const closed = await serve(() => undefined)
    for (const server of servers.splice(0)) server.close()
    expect(await ask(await serve(toSite(closed)))).toMatchObject({ status: 502, failed: false })
  })

  it("cuts the browser's answer when the dev server's breaks off", async () => {
    expect(await ask(await serve(toSite(await rawUpstream(CUT_OFF))))).toMatchObject({ failed: true })
  })

  it('keeps serving after the dev server sends an answer that cannot be read', async () => {
    let asked = 0
    const upstream = await serve((_asked, answer) => {
      asked += 1
      if (asked === 1) answer.socket?.end(UNREADABLE)
      else answer.writeHead(200, { 'content-type': 'text/plain' }).end('page')
    })
    const front = await serve(toSite(upstream))
    await ask(front)
    expect(await ask(front, '/again')).toEqual({ status: 200, body: 'page', failed: false })
  })

  it("says once why the dev server's answer broke off", async () => {
    await ask(await serve(toSite(await rawUpstream(UNREADABLE))))
    await vi.waitFor(() => expect(warn.mock.calls).toEqual([[expect.stringContaining('Parse Error')]]))
  })

  it("stops the dev server's answer when the browser leaves", async () => {
    await expect(leaveMidAnswer()).resolves.toBeUndefined()
  })

  it('says nothing when the browser leaves', async () => {
    await leaveMidAnswer()
    await ask(await serve((_asked, answer) => answer.end()))
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('relay', () => {
  it('answers 502 when the upstream breaks off part of the way through', async () => {
    const upstream = await rawUpstream(CUT_OFF)
    const front = await serve((asked, answer) => void relay(`http://127.0.0.1:${upstream}`, false, '/x', asked, answer))
    expect(await ask(front)).toMatchObject({ status: 502, failed: false })
  })
})
