import { spawn } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { callsOf, ok, start } from './__test-utils__/listener-harness'

describe('createServiceListener deferred start', () => {
  it('creates the exchange inside the event and runs no step until a microtask later', async () => {
    const seen: string[] = []
    const harness = start([(request) => (seen.push(request.path), ok())])
    harness.send()
    const inside = [...seen]
    await flushPromises()
    expect({ inside, later: seen }).toEqual({ inside: [], later: ['/'] })
  })

  it('holds a stream fed by a child that fails to spawn, with no listener of its own, before the failure can reach it', async () => {
    const harness = start([
      () => {
        const child = spawn('a-binary-that-does-not-exist-anywhere', [], { stdio: ['ignore', 'pipe', 'ignore'] })
        const body = new PassThrough()
        child.once('error', (error) => body.destroy(error))
        return { status: 200, headers: {}, body }
      },
    ])
    const { res, finish } = harness.send()
    await new Promise((resolve) => setTimeout(resolve, 50))
    finish()
    await flushPromises()
    expect(callsOf(res, 'writeHead')).toEqual([['writeHead', 500]])
  })

  it('watches the ceiling of a request still unfinished, on the injected clock', async () => {
    const harness = start([() => new Promise(() => undefined)])
    harness.send({ method: 'POST', complete: false })
    await flushPromises()
    expect(harness.timers.map((timer) => timer.ms)).toEqual([60000])
  })

  it('watches the body of a request a step reads', async () => {
    const harness = start([(request) => (void request.body.bytes(), new Promise(() => undefined))], { readIdleTimeoutMs: 30000 })
    harness.send({ method: 'POST', complete: false })
    await flushPromises()
    expect(harness.timers.map((timer) => timer.ms)).toEqual([60000, 30000])
  })

  it('answers 408 through the registry when the ceiling passes', async () => {
    const harness = start([() => new Promise(() => undefined)])
    harness.send({ method: 'POST', complete: false })
    await flushPromises()
    harness.timers[0]?.callback()
    expect(callsOf(harness.socket, 'write')).toEqual([
      ['write', 'HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'],
    ])
  })
})

describe('createServiceListener checkExpectation', () => {
  it('answers 417 with the rendered reason phrase', async () => {
    const harness = start([ok])
    const { res, finish } = harness.send({ unknownExpectation: true })
    await flushPromises()
    finish()
    expect({ heads: callsOf(res, 'writeHead'), body: callsOf(res, 'end') }).toEqual({
      heads: [['writeHead', 417]],
      body: [['end', 'Expectation Failed']],
    })
  })

  it('runs no step', async () => {
    const seen: string[] = []
    const harness = start([(request) => (seen.push(request.path), ok())])
    harness.send({ unknownExpectation: true })
    await flushPromises()
    expect(seen).toEqual([])
  })

  it('emits one request event with the failure annotated', async () => {
    const harness = start([ok])
    const { finish } = harness.send({ unknownExpectation: true, url: '/upload' })
    await flushPromises()
    finish()
    expect(harness.events).toEqual([
      expect.objectContaining({
        type: 'request',
        path: '/upload',
        status: 417,
        outcome: 'sent',
        annotations: { failure: 'expectation-failed' },
      }),
    ])
  })

  it.each([
    ['a malformed target', { url: '/a/../b' }],
    ['a repeated credential', { rawHeaders: ['Authorization', 'Bearer a', 'Authorization', 'Bearer b'] }],
  ])('wins over %s', async (_fault, sending) => {
    const harness = start([ok])
    const { res } = harness.send({ unknownExpectation: true, ...sending })
    await flushPromises()
    expect(callsOf(res, 'writeHead')).toEqual([['writeHead', 417]])
  })

  it('closes the connection when the announced body has not arrived', async () => {
    const harness = start([ok])
    const { res } = harness.send({ unknownExpectation: true, method: 'POST', complete: false })
    await flushPromises()
    expect(callsOf(res, 'setHeader')).toContainEqual(['setHeader', 'Connection', 'close'])
  })

  it('keeps the connection when the request has arrived whole', async () => {
    const harness = start([ok])
    const { res } = harness.send({ unknownExpectation: true })
    await flushPromises()
    expect(callsOf(res, 'setHeader').map(([, name]) => name)).not.toContain('Connection')
  })

  it('leaves a request that arrives through checkContinue to the steps, with its interim answer at the first read', async () => {
    const harness = start([async (request) => ({ status: 200, headers: {}, body: await request.body.bytes() })])
    const { res } = harness.send({ expectsContinue: true, method: 'POST' })
    await flushPromises()
    expect(callsOf(res, 'writeContinue')).toEqual([['writeContinue']])
  })
})
