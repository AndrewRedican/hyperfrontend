import { describe, expect, it } from '@hyperfrontend/testing'
import { forgeError, isForgeError } from './error'

const BRAND = Symbol.for('@hyperfrontend/forge/error')

describe('forgeError', () => {
  it('builds an error with its kind and its message, and nothing else when no option is given', () => {
    const error = forgeError('refused', 'The host said no.')
    expect({ isError: error instanceof Error, name: error.name, message: error.message, own: { ...error } }).toEqual({
      isError: true,
      name: 'ForgeError',
      message: 'The host said no.',
      own: { kind: 'refused', retryAfterMs: null, detail: null },
    })
  })

  it("carries how long to wait and the other side's own code", () => {
    expect({ ...forgeError('limited', 'The host asked to wait.', { retryAfterMs: 30000, detail: '429' }) }).toEqual({
      kind: 'limited',
      retryAfterMs: 30000,
      detail: '429',
    })
  })

  it('carries one option without the other', () => {
    expect({ ...forgeError('unavailable', 'No answer.', { detail: 'ECONNRESET' }) }).toEqual({
      kind: 'unavailable',
      retryAfterMs: null,
      detail: 'ECONNRESET',
    })
  })

  it('marks the error under a registered symbol, out of sight of an enumeration', () => {
    expect((forgeError('refused', 'The host said no.') as unknown as Record<symbol, unknown>)[BRAND]).toBe(true)
  })
})

describe('isForgeError', () => {
  it.each(['refused', 'unavailable', 'limited'] as const)('recognises a failure of the kind %s', (kind) => {
    expect(isForgeError(forgeError(kind, 'It failed.'))).toBe(true)
  })

  it('recognises what another copy of the package built', () => {
    expect(isForgeError({ [BRAND]: true, kind: 'limited', retryAfterMs: null, detail: null, message: 'It failed.' })).toBe(true)
  })

  it.each([
    ['an error of another kind', new Error('It failed.')],
    ['an object with the fields and no mark', { kind: 'refused', retryAfterMs: null, detail: null }],
    ['a marked object with a kind the package does not have', { [BRAND]: true, kind: 'forbidden' }],
    ['a marked object with no kind', { [BRAND]: true }],
    ['null', null],
    ['nothing', undefined],
    ['text', 'refused'],
    ['a function', () => 'refused'],
  ])('refuses %s', (_title, value) => {
    expect(isForgeError(value)).toBe(false)
  })

  it('answers false, and does not throw, for a value whose members throw when read', () => {
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error('No reading.')
        },
      }
    )
    expect(isForgeError(hostile)).toBe(false)
  })
})
