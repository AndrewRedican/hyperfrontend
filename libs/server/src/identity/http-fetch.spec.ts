import type { IncomingMessage, RequestOptions, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { RequestFunction } from '../service/request-function'
import type { HttpAnswer, HttpCall } from './types'
import { createServer, request as plainRequest } from 'node:http'
import { createDeferred, describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { createHttpFetch } from './http-fetch'

/** One request as the loopback server received it. */
interface Received {
  /** The request method. */
  readonly method: string | undefined
  /** The request target. */
  readonly url: string | undefined
  /** The request headers, names in lower case. */
  readonly headers: IncomingMessage['headers']
  /** The request body as text. */
  readonly body: string
}

/** A loopback server for one test. */
interface Loopback {
  /** The server's origin, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** The port the system picked. */
  readonly port: number
  /** Every request received so far. */
  readonly received: Received[]
}

type Answer = (response: ServerResponse, received: Received) => void

/**
 * Runs a test against a `node:http` server on a loopback port the system picks, and closes the server afterwards with every connection it still holds.
 *
 * @param answer - Answers one request, or leaves it unanswered.
 * @param run - The test body.
 * @returns What the test body returned.
 */
const withServer = async <Result>(answer: Answer, run: (loopback: Loopback) => Promise<Result>): Promise<Result> => {
  const received: Received[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const seen = { method: request.method, url: request.url, headers: request.headers, body: Buffer.concat(chunks).toString() }
      received.push(seen)
      answer(response, seen)
    })
  })
  const listening = createDeferred<void>()
  server.listen(0, '127.0.0.1', () => listening.resolve())
  await listening.promise
  const { port } = server.address() as AddressInfo
  try {
    return await run({ origin: `http://127.0.0.1:${port}`, port, received })
  } finally {
    const closed = createDeferred<void>()
    server.close(() => closed.resolve())
    server.closeAllConnections()
    await closed.promise
  }
}

/**
 * Builds a call with the bounds a document fetch has.
 *
 * @param url - The address called.
 * @param overrides - Members that replace the defaults.
 * @returns A GET with no body, a bound of 1024 bytes and five seconds, unless overridden.
 */
const callTo = (url: string, overrides: Partial<HttpCall> = {}): HttpCall => ({
  url,
  method: 'GET',
  headers: { Accept: 'application/json' },
  body: null,
  maxBytes: 1024,
  timeoutMs: 5000,
  signal: null,
  ...overrides,
})

/**
 * Settles a call into what a spec asserts on.
 *
 * @param pending - The call.
 * @returns The status and the body as text, or the message it rejected with.
 */
const outcome = (pending: Promise<HttpAnswer>): Promise<unknown> =>
  pending.then(
    (answer) => ({ status: answer.status, body: Buffer.from(answer.body).toString() }),
    (error: Error) => error.message
  )

/**
 * Builds a request function that records the options of every call and sends the request to a loopback port over plain http.
 *
 * @param seen - Receives the options of each call.
 * @param port - The loopback port the request goes to, whatever its options say.
 * @returns The request function.
 */
const recordingRequest =
  (seen: RequestOptions[], port: number): RequestFunction =>
  (options, onResponse) => {
    seen.push(options)
    return plainRequest({ ...options, hostname: '127.0.0.1', port }, onResponse)
  }

const ok: Answer = (response) => response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"keys":[]}')
const silent: Answer = () => undefined

describe('createHttpFetch', () => {
  it('resolves a GET with the status and the whole body', async () => {
    const answer = await withServer(ok, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))
    expect(answer).toEqual({ status: 200, body: '{"keys":[]}' })
  })

  it('sends the method, the path with its query, the headers of the call and Accept-Encoding: identity', async () => {
    const seen = await withServer(ok, async ({ origin, received }) => {
      await createHttpFetch()(callTo(`${origin}/jwks?v=2`))
      return received.map(({ method, url, headers }) => ({ method, url, accept: headers.accept, encoding: headers['accept-encoding'] }))
    })
    expect(seen).toEqual([{ method: 'GET', url: '/jwks?v=2', accept: 'application/json', encoding: 'identity' }])
  })

  it('sends the body and the headers of a POST as given', async () => {
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic cmVwb3J0czpzZWNyZXQ=' }
    const seen = await withServer(ok, async ({ origin, received }) => {
      await createHttpFetch()(callTo(`${origin}/token`, { method: 'POST', headers, body: 'grant_type=authorization_code&code=abc' }))
      return received.map((request) => ({
        method: request.method,
        body: request.body,
        type: request.headers['content-type'],
        authorization: request.headers.authorization,
        length: request.headers['content-length'],
      }))
    })
    expect(seen).toEqual([
      {
        method: 'POST',
        body: 'grant_type=authorization_code&code=abc',
        type: 'application/x-www-form-urlencoded',
        authorization: 'Basic cmVwb3J0czpzZWNyZXQ=',
        length: '38',
      },
    ])
  })

  it('returns a 302 as an answer', async () => {
    const redirect: Answer = (response) => response.writeHead(302, { Location: '/elsewhere' }).end('moved')
    expect(await withServer(redirect, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))).toEqual({
      status: 302,
      body: 'moved',
    })
  })

  it('does not follow a 302', async () => {
    const redirect: Answer = (response) => response.writeHead(302, { Location: '/elsewhere' }).end()
    const targets = await withServer(redirect, async ({ origin, received }) => {
      await createHttpFetch()(callTo(`${origin}/jwks`))
      return received.map(({ url }) => url)
    })
    expect(targets).toEqual(['/jwks'])
  })

  it('accepts a body of exactly the bound', async () => {
    const exact: Answer = (response) => response.end('a'.repeat(1024))
    const answer = await withServer(exact, ({ origin }) => createHttpFetch()(callTo(`${origin}/jwks`)))
    expect(answer.body).toHaveLength(1024)
  })

  it('refuses a body whose declared length is past the bound', async () => {
    const large: Answer = (response) => response.writeHead(200, { 'Content-Length': '1025' }).end('a'.repeat(1025))
    expect(await withServer(large, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))).toBe(
      'identity http: the answer is larger than the bound'
    )
  })

  it('refuses a body that declares no length once its count is past the bound', async () => {
    const streamed: Answer = (response) => {
      response.writeHead(200, { 'Transfer-Encoding': 'chunked' })
      response.write('a'.repeat(1000))
      response.end('a'.repeat(25))
    }
    expect(await withServer(streamed, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))).toBe(
      'identity http: the answer is larger than the bound'
    )
  })

  it('cuts a call that is not answered within its time, on the injected clock', async () => {
    const clock = handClock()
    const message = await withServer(silent, ({ origin }) => {
      const pending = outcome(createHttpFetch({ clock })(callTo(`${origin}/jwks`, { timeoutMs: 5000 })))
      clock.advance(5000)
      return pending
    })
    expect(message).toBe('identity http: the call timed out')
  })

  it('does not cut a call one millisecond before its time', async () => {
    const clock = handClock()
    const state = await withServer(silent, async ({ origin }) => {
      const settled: unknown[] = []
      const pending = outcome(createHttpFetch({ clock })(callTo(`${origin}/jwks`, { timeoutMs: 5000 }))).then((value) =>
        settled.push(value)
      )
      clock.advance(4999)
      const before = [...settled]
      clock.advance(1)
      await pending
      return { before, pending: clock.pending() }
    })
    expect(state).toEqual({ before: [], pending: [] })
  })

  it('clears its timer once a call is answered', async () => {
    const clock = handClock()
    await withServer(ok, ({ origin }) => createHttpFetch({ clock })(callTo(`${origin}/jwks`)))
    expect(clock.pending()).toEqual([])
  })

  it('rejects a call whose signal has aborted already, without asking for a request', async () => {
    const controller = new AbortController()
    controller.abort()
    const asked: RequestOptions[] = []
    const message = await outcome(
      createHttpFetch({ request: recordingRequest(asked, 1) })(callTo('http://127.0.0.1:1/jwks', { signal: controller.signal }))
    )
    expect({ message, asked }).toEqual({ message: 'identity http: the call was aborted', asked: [] })
  })

  it('cuts a call whose signal aborts while it waits', async () => {
    const controller = new AbortController()
    const message = await withServer(silent, async ({ origin, received }) => {
      const pending = outcome(createHttpFetch()(callTo(`${origin}/jwks`, { signal: controller.signal })))
      await waitUntil(() => received.length === 1)
      controller.abort()
      return pending
    })
    expect(message).toBe('identity http: the call was aborted')
  })

  it('resolves a call that has a signal which never aborts', async () => {
    const answer = await withServer(ok, ({ origin }) =>
      outcome(createHttpFetch()(callTo(`${origin}/jwks`, { signal: new AbortController().signal })))
    )
    expect(answer).toEqual({ status: 200, body: '{"keys":[]}' })
  })

  it('rejects when the connection is refused', async () => {
    const port = await withServer(silent, ({ port: taken }) => Promise.resolve(taken))
    expect(await outcome(createHttpFetch()(callTo(`http://127.0.0.1:${port}/jwks`)))).toBe('identity http: the call could not be completed')
  })

  it('rejects when the connection is cut inside the body', async () => {
    const cut: Answer = (response) => {
      response.writeHead(200, { 'Content-Length': '100' })
      response.write('partial', () => response.socket?.destroy())
    }
    expect(await withServer(cut, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))).toBe(
      'identity http: the call could not be completed'
    )
  })

  it('holds no part of the URL in any message it rejects with', async () => {
    const clock = handClock()
    const controller = new AbortController()
    controller.abort()
    const large: Answer = (response) => response.end('a'.repeat(2000))
    const messages = await withServer(large, async ({ origin, port }) => {
      const http = createHttpFetch({ clock })
      const closed = await withServer(silent, ({ port: taken }) => Promise.resolve(taken))
      return [
        await outcome(http(callTo(`${origin}/secret-path?token=marker`))),
        await outcome(http(callTo(`${origin}/secret-path?token=marker`, { signal: controller.signal }))),
        await outcome(http(callTo(`http://127.0.0.1:${closed}/secret-path?token=marker`))),
        await outcome(http(callTo(`ftp://127.0.0.1:${port}/secret-path?token=marker`))),
      ].filter((message) => typeof message !== 'string' || /127\.0\.0\.1|secret-path|marker|\d{4,5}/.test(message))
    })
    expect(messages).toEqual([])
  })

  it('makes every call with agent: false', async () => {
    const seen: RequestOptions[] = []
    await withServer(ok, async ({ origin, port }) => {
      const http = createHttpFetch({ request: recordingRequest(seen, port), secureRequest: recordingRequest(seen, port) })
      await http(callTo(`${origin}/jwks`))
      await http(callTo('https://localhost/token', { method: 'POST', body: 'a=b' }))
    })
    expect(seen.map((options) => options.agent)).toEqual([false, false])
  })

  it('takes the secure request function for an https URL and hands it the host, the port and the path', async () => {
    const plain: RequestOptions[] = []
    const secure: RequestOptions[] = []
    await withServer(ok, ({ port }) =>
      createHttpFetch({ request: recordingRequest(plain, port), secureRequest: recordingRequest(secure, port) })(
        callTo('https://issuer.example:8443/realms/main/jwks?v=2')
      )
    )
    expect({ plain: plain.length, secure: secure.map(({ method, hostname, port, path }) => ({ method, hostname, port, path })) }).toEqual({
      plain: 0,
      secure: [{ method: 'GET', hostname: 'issuer.example', port: '8443', path: '/realms/main/jwks?v=2' }],
    })
  })

  it('answers an https call from what the secure request function reached', async () => {
    const answer = await withServer(ok, ({ port }) =>
      outcome(createHttpFetch({ secureRequest: recordingRequest([], port) })(callTo('https://issuer.example/jwks')))
    )
    expect(answer).toEqual({ status: 200, body: '{"keys":[]}' })
  })

  it('leaves the port to the scheme when the URL names none', async () => {
    const secure: RequestOptions[] = []
    await withServer(ok, ({ port }) =>
      createHttpFetch({ secureRequest: recordingRequest(secure, port) })(callTo('https://issuer.example/jwks'))
    )
    expect(secure.map((options) => options.port)).toEqual([''])
  })

  it('hands an IPv6 loopback address over without its brackets', async () => {
    const plain: RequestOptions[] = []
    await withServer(ok, ({ port }) => createHttpFetch({ request: recordingRequest(plain, port) })(callTo('http://[::1]:9000/jwks')))
    expect(plain.map((options) => options.hostname)).toEqual(['::1'])
  })

  it('is not moved by a proxy variable in the environment', async () => {
    const previous = process.env['HTTPS_PROXY']
    process.env['HTTPS_PROXY'] = 'http://127.0.0.1:1'
    process.env['HTTP_PROXY'] = 'http://127.0.0.1:1'
    try {
      const answer = await withServer(ok, ({ origin }) => outcome(createHttpFetch()(callTo(`${origin}/jwks`))))
      expect(answer).toEqual({ status: 200, body: '{"keys":[]}' })
    } finally {
      delete process.env['HTTP_PROXY']
      if (previous === undefined) delete process.env['HTTPS_PROXY']
      else process.env['HTTPS_PROXY'] = previous
    }
  })

  for (const [title, url] of [
    ['a URL of another scheme', 'ftp://127.0.0.1/jwks'],
    ['an http URL off loopback', 'http://issuer.example/jwks'],
    ['a URL with credentials', 'https://user:pass@issuer.example/jwks'],
    ['text that is no URL', '/jwks'],
  ] as const) {
    it(`refuses ${title} before any request is asked for`, async () => {
      const asked: RequestOptions[] = []
      const message = await outcome(
        createHttpFetch({ request: recordingRequest(asked, 1), secureRequest: recordingRequest(asked, 1) })(callTo(url))
      )
      expect({ message, asked }).toEqual({
        message: 'identity http: the address is neither an https URL nor an http URL on a loopback host',
        asked: [],
      })
    })
  }

  it('freezes the answer', async () => {
    const answer = await withServer(ok, ({ origin }) => createHttpFetch()(callTo(`${origin}/jwks`)))
    expect(Object.isFrozen(answer)).toBe(true)
  })
})
