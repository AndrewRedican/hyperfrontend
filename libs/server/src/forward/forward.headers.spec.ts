import type { OutgoingHttpHeaders } from 'node:http'
import type { Socket } from 'node:net'
import type { Sending } from './__test-utils__/gateway'
import type { Upstream } from './upstream-check'
import { afterEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createSecret } from '../environment/secret'
import { endAll, forwardTo, send } from './__test-utils__/gateway'
import { rawUpstream } from './__test-utils__/raw-upstream'
import { reply, standIn } from './__test-utils__/upstream'

afterEach(endAll)

const KEY = 'gateway-key-of-thirty-two-chars!'

/**
 * Sends one request through a gateway and lists the header lines the stand-in received, names lower-cased.
 *
 * @param sending - What the client sends.
 * @param upstream - Members of the upstream besides its origin.
 * @param gatewayHops - The gateway's trusted hops.
 * @returns Each header name with every value it arrived with.
 */
const received = async (sending: Sending, upstream: Partial<Upstream> = {}, gatewayHops = 0): Promise<Record<string, string[]>> => {
  const stand = await standIn()
  const gateway = await forwardTo(stand.origin, upstream, { trustedProxyHops: gatewayHops })
  await send(gateway.port, sending)
  const raw = stand.requests[0]?.rawHeaders ?? []
  const lines: Record<string, string[]> = {}
  raw.forEach((entry, index) => {
    if (index % 2 === 0) {
      const name = entry.toLowerCase()
      lines[name] = [...(lines[name] ?? []), raw[index + 1] as string]
    }
  })
  return lines
}

/**
 * Answers through a gateway with the given headers and reads what the client got.
 *
 * @param headers - What the stand-in answers with.
 * @param status - The status; 200 when omitted.
 * @param sending - What the client sends.
 * @returns The client's answer.
 */
const answeredWith = async (headers: OutgoingHttpHeaders, status = 200, sending: Sending = {}): ReturnType<typeof send> => {
  const stand = await standIn(reply(status, headers, status === 204 || status === 304 ? '' : 'body'))
  const gateway = await forwardTo(stand.origin)
  return send(gateway.port, sending)
}

/**
 * Answers through a gateway with raw bytes and reads what the client got.
 *
 * @param head - The upstream's answer as written on the wire.
 * @returns The client's answer.
 */
const rawAnswer = async (head: string): ReturnType<typeof send> => {
  const upstream = await rawUpstream((socket: Socket) => socket.end(head))
  const gateway = await forwardTo(upstream.origin)
  return send(gateway.port)
}

describe('the request headers sent upstream', () => {
  it.each([
    ['keep-alive', 'timeout=5'],
    ['proxy-connection', 'keep-alive'],
    ['te', 'trailers'],
    ['trailer', 'x-check'],
    ['upgrade', 'websocket'],
    ['proxy-authorization', 'Basic b25lOnR3bw=='],
  ])('removes %s', async (name, value) => {
    const sending = { method: 'POST', headers: { [name]: value, 'transfer-encoding': 'chunked' }, body: Buffer.from('body') }
    expect((await received(sending))[name]).toBeUndefined()
  })

  it('removes the client Connection header and writes its own', async () => {
    expect((await received({ headers: { connection: 'x-note' } }))['connection']).toEqual(['close'])
  })

  it('removes a header the client Connection lists', async () => {
    expect((await received({ headers: { connection: 'x-note', 'x-note': 'drop' } }))['x-note']).toBeUndefined()
  })

  it('reads the Connection list with odd spacing and empty entries', async () => {
    const lines = await received({ headers: { connection: 'X-Note , ,Keep-Alive', 'x-note': 'drop', 'x-kept': 'kept' } })
    expect({ note: lines['x-note'], kept: lines['x-kept'] }).toEqual({ note: undefined, kept: ['kept'] })
  })

  it('lets no Connection entry remove what the forwarder writes', async () => {
    const lines = await received(
      {
        method: 'POST',
        headers: { connection: 'host, x-forwarded-for, x-gateway-key, content-length', 'content-length': '4' },
        body: Buffer.from('body'),
      },
      { key: createSecret(KEY), keyHeader: 'x-gateway-key' },
      1
    )
    expect([lines['host']?.length, lines['x-forwarded-for'], lines['x-gateway-key'], lines['content-length']]).toEqual([
      1,
      ['127.0.0.1'],
      [KEY],
      ['4'],
    ])
  })

  it("writes the origin's host and port as Host", async () => {
    const stand = await standIn()
    const gateway = await forwardTo(stand.origin)
    await send(gateway.port, { headers: { host: 'api.example' } })
    expect(stand.requests[0]?.req.headers.host).toBe(`127.0.0.1:${stand.port}`)
  })

  it('writes exactly one X-Forwarded-For line, the address the gateway read', async () => {
    expect((await received({ headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.5' } }, {}, 1))['x-forwarded-for']).toEqual([
      '203.0.113.5',
    ])
  })

  it('writes no X-Forwarded-For when the address read is no IP address', async () => {
    expect((await received({ headers: { 'x-forwarded-for': 'unknown' } }, {}, 1))['x-forwarded-for']).toBeUndefined()
  })

  it.each([['forwarded'], ['x-real-ip'], ['x-forwarded-host'], ['x-forwarded-proto'], ['x-forwarded-port']])(
    "removes the client's %s",
    async (name) => {
      expect((await received({ headers: { [name]: '203.0.113.9' } }))[name]).toBeUndefined()
    }
  )

  it("replaces the client's value of the key header by the key", async () => {
    const lines = await received({ headers: { 'x-gateway-key': 'forged' } }, { key: createSecret(KEY), keyHeader: 'x-gateway-key' })
    expect(lines['x-gateway-key']).toEqual([KEY])
  })

  it("passes the client's X-Api-Key beside a key under another header", async () => {
    const lines = await received({ headers: { 'x-api-key': 'client-key' } }, { key: createSecret(KEY), keyHeader: 'x-gateway-key' })
    expect(lines['x-api-key']).toEqual(['client-key'])
  })

  it("passes the client's X-Api-Key without a key", async () => {
    expect((await received({ headers: { 'x-api-key': 'client-key' } }))['x-api-key']).toEqual(['client-key'])
  })

  it('passes the caller credentials and the content headers unchanged', async () => {
    const headers = {
      authorization: 'Bearer token',
      cookie: 'a=1; b=2',
      'accept-encoding': 'gzip',
      'content-encoding': 'gzip',
      'x-note': 'note',
    }
    const lines = await received({ headers })
    expect(Object.keys(headers).map((name) => lines[name])).toEqual([['Bearer token'], ['a=1; b=2'], ['gzip'], ['gzip'], ['note']])
  })

  it('passes the target byte for byte', async () => {
    const stand = await standIn()
    const gateway = await forwardTo(stand.origin)
    await send(gateway.port, { path: '/v1/a%20b/badge.svg?x=%2F&y' })
    expect(stand.requests[0]?.url).toBe('/v1/a%20b/badge.svg?x=%2F&y')
  })
})

describe('the answer headers sent to the client', () => {
  it.each([
    ['keep-alive', 'timeout=5'],
    ['proxy-authenticate', 'Basic'],
    ['trailer', 'x-check'],
    ['upgrade', 'h2c'],
    ['te', 'trailers'],
    ['proxy-connection', 'keep-alive'],
  ])('removes %s', async (name, value) => {
    expect((await answeredWith({ [name]: value })).headers[name]).toBeUndefined()
  })

  it("removes a name the upstream's Connection lists", async () => {
    expect((await answeredWith({ connection: 'x-note', 'x-note': 'drop' })).headers['x-note']).toBeUndefined()
  })

  it('passes two cookies of one name with different paths as two lines, in order', async () => {
    const reply = await answeredWith({ 'set-cookie': ['a=1; Path=/', 'a=2; Path=/v1'] })
    expect(reply.headers['set-cookie']).toEqual(['a=1; Path=/', 'a=2; Path=/v1'])
  })

  it('drops an empty Set-Cookie line and keeps the status', async () => {
    const reply = await rawAnswer('HTTP/1.1 201 Created\r\nSet-Cookie: \r\nSet-Cookie: a=1\r\nContent-Length: 0\r\n\r\n')
    expect({ status: reply.status, cookies: reply.headers['set-cookie'] }).toEqual({ status: 201, cookies: ['a=1'] })
  })

  it("keeps a HEAD answer's length and sends no body", async () => {
    const reply = await answeredWith({ 'content-length': '4' }, 200, { method: 'HEAD' })
    expect({ length: reply.headers['content-length'], body: reply.body.length }).toEqual({ length: '4', body: 0 })
  })

  it("keeps a 304 answer's length", async () => {
    expect((await rawAnswer('HTTP/1.1 304 Not Modified\r\nContent-Length: 9\r\n\r\n')).headers['content-length']).toBe('9')
  })

  it('sends a 204 with no length', async () => {
    expect((await answeredWith({}, 204)).headers['content-length']).toBeUndefined()
  })

  it('drops an informational 103 and passes the final answer', async () => {
    const reply = await rawAnswer('HTTP/1.1 103 Early Hints\r\nLink: </a.css>\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok')
    expect({ status: reply.status, body: reply.body.toString() }).toEqual({ status: 200, body: 'ok' })
  })

  it('collapses two equal Location lines into one', async () => {
    const reply = await rawAnswer('HTTP/1.1 302 Found\r\nLocation: /a\r\nLocation: /a\r\nContent-Length: 0\r\n\r\n')
    expect(reply.headers['location']).toBe('/a')
  })

  it('joins any other repeated header with a comma', async () => {
    const reply = await rawAnswer('HTTP/1.1 200 OK\r\nX-Note: a\r\nX-Note: b\r\nContent-Length: 0\r\n\r\n')
    expect(reply.headers['x-note']).toBe('a, b')
  })

  it('answers 502 for two different Content-Type lines', async () => {
    const reply = await rawAnswer('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Type: text/html\r\nContent-Length: 0\r\n\r\n')
    expect(reply.status).toBe(502)
  })
})
