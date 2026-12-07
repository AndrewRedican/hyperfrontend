import { describe, expect, it } from '@hyperfrontend/testing'
import { ROUTE_BOUNDS, readRouteBounds, sendRouteBounds } from './route-bounds'

/**
 * Builds a context whose receiver records what it was given.
 *
 * @returns The context and the list of arguments its receiver received.
 */
const receiving = (): { readonly context: object; readonly received: unknown[] } => {
  const received: unknown[] = []
  return { context: { [ROUTE_BOUNDS]: (bounds: unknown) => void received.push(bounds) }, received }
}

describe('sendRouteBounds', () => {
  it('calls the receiver with one object of the bounds that are set, and none that is not', () => {
    const { context, received } = receiving()
    sendRouteBounds(context, { requestTimeoutMs: 900000, readIdleTimeoutMs: undefined, streamIdleTimeoutMs: 30000 })
    expect(received).toEqual([{ requestTimeoutMs: 900000, streamIdleTimeoutMs: 30000 }])
  })

  it('freezes the object it sends', () => {
    const { context, received } = receiving()
    sendRouteBounds(context, { readIdleTimeoutMs: 30000 })
    expect(Object.isFrozen(received[0])).toBe(true)
  })

  it('does nothing for a context without the member', () => {
    expect(() => sendRouteBounds({}, { requestTimeoutMs: 1 })).not.toThrow()
  })

  it('does nothing for a member that is no function', () => {
    expect(() => sendRouteBounds({ [ROUTE_BOUNDS]: 'receiver' }, { requestTimeoutMs: 1 })).not.toThrow()
  })

  it('does not throw for a context whose read throws', () => {
    const context = Object.defineProperty({}, ROUTE_BOUNDS, {
      get: () => {
        throw new Error('a getter that throws')
      },
    })
    expect(() => sendRouteBounds(context, { requestTimeoutMs: 1 })).not.toThrow()
  })

  it('meets a receiver of another copy through the registered symbol', () => {
    const received: unknown[] = []
    sendRouteBounds(
      { [Symbol.for('@hyperfrontend/server/route-bounds')]: (bounds: unknown) => void received.push(bounds) },
      { requestTimeoutMs: 5 }
    )
    expect(received).toEqual([{ requestTimeoutMs: 5 }])
  })
})

describe('readRouteBounds', () => {
  it.each([['requestTimeoutMs'], ['readIdleTimeoutMs'], ['streamIdleTimeoutMs']])('reads %s apart from the others', (name) => {
    expect(readRouteBounds({ [name]: 30000 })).toEqual({ [name]: 30000 })
  })

  it('reads all three together', () => {
    expect(readRouteBounds({ requestTimeoutMs: 1, readIdleTimeoutMs: 2, streamIdleTimeoutMs: 2147483647 })).toEqual({
      requestTimeoutMs: 1,
      readIdleTimeoutMs: 2,
      streamIdleTimeoutMs: 2147483647,
    })
  })

  it.each([[0], [-1], [1.5], ['30000'], [2147483648], [Number.NaN], [null]])(
    'ignores a bound given as %p and keeps the others',
    (value) => {
      expect(readRouteBounds({ requestTimeoutMs: value, streamIdleTimeoutMs: 30000 })).toEqual({ streamIdleTimeoutMs: 30000 })
    }
  )

  it('ignores a member it does not know, so a later copy may send a bound this one does not have', () => {
    expect(readRouteBounds({ responseTimeoutMs: 5000, readIdleTimeoutMs: 30000 })).toEqual({ readIdleTimeoutMs: 30000 })
  })

  it.each([[undefined], [null], ['900000'], [900000]])('ignores an argument that is no object, given as %p', (value) => {
    expect(readRouteBounds(value)).toEqual({})
  })

  it('ignores whole an argument whose read throws, and never throws itself', () => {
    const value = Object.defineProperty({ requestTimeoutMs: 1 }, 'readIdleTimeoutMs', {
      enumerable: true,
      get: () => {
        throw new Error('a getter that throws')
      },
    })
    expect(readRouteBounds(value)).toEqual({})
  })

  it('freezes what it reads', () => {
    expect(Object.isFrozen(readRouteBounds({ requestTimeoutMs: 1 }))).toBe(true)
  })
})
