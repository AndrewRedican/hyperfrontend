import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { clientAddress, resolveHops } from './client-address'
import { createExchange } from './exchange'

const FORWARDED: IncomingHttpHeaders = { 'x-forwarded-for': '198.51.100.1, 203.0.113.5' }

/**
 * Starts an exchange over a fake request, response and socket, with a hop function or count.
 *
 * @param hops - The service's trusted hops.
 * @param url - The raw target; a malformed one is refused.
 * @returns The exchange the request starts.
 */
const exchangeOf = (hops: Parameters<typeof resolveHops>[0], url = '/'): ReturnType<typeof createExchange> => {
  const socket = Object.assign(new EventEmitter(), { remoteAddress: '192.0.2.7' })
  const req = Object.assign(new PassThrough(), { method: 'GET', url, headers: FORWARDED, rawHeaders: [], complete: true, socket })
  const res = Object.assign(new EventEmitter(), { socket, writableFinished: false })
  return createExchange(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    { bodyBytes: 16, trustedProxyHops: hops, ...SERVICE_BOUNDS },
    { now: () => 0, setTimeout: () => 0, clearTimeout: () => undefined },
    () => undefined,
    false
  )
}

describe('clientAddress', () => {
  it('reads the entry as many places from the right as there are hops', () => {
    expect(clientAddress(FORWARDED, '10.0.0.2', 1)).toBe('203.0.113.5')
  })

  it('reads the socket peer with no hop', () => {
    expect(clientAddress(FORWARDED, '10.0.0.2', 0)).toBe('10.0.0.2')
  })

  it('reads an empty address when the socket reports none and no entry is believed', () => {
    expect(clientAddress({}, undefined, 0)).toBe('')
  })
})

describe('resolveHops', () => {
  it('reads the last entry of X-Forwarded-For for a function that returns 1', () => {
    expect(resolveHops(() => 1, FORWARDED, '10.0.0.2')).toEqual({ address: '203.0.113.5' })
  })

  it('applies a number as it is', () => {
    expect(resolveHops(2, FORWARDED, '10.0.0.2')).toEqual({ address: '198.51.100.1' })
  })

  it('reports a returned value that is no hop count as the failure', () => {
    expect(resolveHops(() => 17, FORWARDED, '10.0.0.2')).toEqual({ error: 17 })
  })

  it('reports what the function threw as the failure', () => {
    const thrown = new RangeError('no')
    expect(
      resolveHops(
        () => {
          throw thrown
        },
        FORWARDED,
        '10.0.0.2'
      )
    ).toEqual({ error: thrown })
  })

  it('handles the rejection of a thenable the function returned', () => {
    const then = jest.fn()
    resolveHops(() => ({ then }) as unknown as number, FORWARDED, '10.0.0.2')
    expect(then).toHaveBeenCalledWith(undefined, expect.any(Function))
  })

  it('refuses a thenable whose then throws without throwing itself', () => {
    const chosen = {
      then: () => {
        throw new Error('no')
      },
    }
    expect(resolveHops(() => chosen as unknown as number, FORWARDED, '10.0.0.2')).toEqual({ error: chosen })
  })

  it('refuses null without reading a member of it', () => {
    expect(resolveHops(() => null as unknown as number, FORWARDED, '10.0.0.2')).toEqual({ error: null })
  })

  it('ignores the handler of a rejected promise, so the rejection is never unhandled', async () => {
    const rejected = Promise.reject(new Error('no'))
    resolveHops(() => rejected as unknown as number, FORWARDED, '10.0.0.2')
    await expect(
      rejected.then(
        () => 'kept',
        () => 'handled'
      )
    ).resolves.toBe('handled')
  })
})

describe('createExchange with trusted hops', () => {
  it('hands the hop function the frozen copy of the headers', () => {
    let seen: unknown = null
    exchangeOf((headers) => {
      seen = headers
      return 0
    })
    expect(Object.isFrozen(seen)).toBe(true)
  })

  it('hands the hop function the same object the request carries', () => {
    let seen: unknown = null
    const exchange = exchangeOf((headers) => {
      seen = headers
      return 0
    })
    expect(exchange.request?.headers).toBe(seen)
  })

  it('calls the hop function for a refused target too', () => {
    const hops = jest.fn(() => 0)
    exchangeOf(hops, '/a b')
    expect(hops.mock.calls.length).toBe(1)
  })

  it('gives the context the address a function chose', () => {
    expect(exchangeOf(() => 1).context.client.address).toBe('203.0.113.5')
  })

  it('gives the context an empty address when the function fails', () => {
    expect(exchangeOf(() => 1.5).context.client.address).toBe('')
  })
})
