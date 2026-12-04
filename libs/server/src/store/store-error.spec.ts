import type { StoreErrorCode } from './store-error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError, isHttpError } from '../service/http-error'
import { isStoreError, storeError } from './store-error'

const BRAND = Symbol.for('@hyperfrontend/server/store-error')
const HTTP_BRAND = Symbol.for('@hyperfrontend/server/http-error')

const RETRY_SOON = { 'Retry-After': '1' }

// note: Every code with the status and the headers a response carries when nothing catches the failure.
const RENDERINGS: readonly (readonly [StoreErrorCode, number, Record<string, string>])[] = [
  ['store-argument-invalid', 500, {}],
  ['store-cursor-invalid', 500, {}],
  ['store-value-too-large', 500, {}],
  ['store-value-invalid', 500, {}],
  ['store-digest-mismatch', 500, {}],
  ['store-busy', 503, RETRY_SOON],
  ['store-unavailable', 503, RETRY_SOON],
  ['store-closed', 503, {}],
  ['store-full', 507, {}],
  ['store-corrupt', 500, {}],
  ['store-failed', 500, {}],
]

/**
 * Builds what another inlined copy of the package would reject with: an object carrying both registered marks.
 *
 * @param fields - The fields the object carries beside the marks.
 * @returns The marked object.
 */
const lookAlike = (fields: Record<string, unknown>): unknown => ({ [HTTP_BRAND]: true, [BRAND]: true, ...fields })

describe('storeError', () => {
  it.each(RENDERINGS)('renders %s with status %s', (code, status, headers) => {
    const error = storeError(code)
    expect({ code: error.code, status: error.status, headers: error.headers }).toEqual({ code, status, headers })
  })

  it('is an Error', () => {
    expect(storeError('store-failed')).toBeInstanceOf(Error)
  })

  it('is named HttpError', () => {
    expect(storeError('store-failed').name).toBe('HttpError')
  })

  it('has the code as its message', () => {
    expect(storeError('store-corrupt').message).toBe('store-corrupt')
  })

  it('is an HttpError to the kernel', () => {
    expect(isHttpError(storeError('store-closed'))).toBe(true)
  })

  it('freezes its headers', () => {
    expect(Object.isFrozen(storeError('store-busy').headers)).toBe(true)
  })

  it('gives each failure headers of its own', () => {
    expect(storeError('store-busy').headers).not.toBe(storeError('store-busy').headers)
  })

  it('carries the mark another copy of the package looks for', () => {
    expect((storeError('store-full') as unknown as Record<symbol, unknown>)[BRAND]).toBe(true)
  })

  it('keeps the mark out of its enumerable fields', () => {
    expect(Object.keys(storeError('store-full')).sort()).toEqual(['code', 'headers', 'status'])
  })

  it('keeps its mark against assignment', () => {
    const error = storeError('store-busy')
    try {
      Object.assign(error, { [BRAND]: false })
    } catch {
      // note: an assignment to a read-only field throws in strict code, which is the refusal under test
    }
    expect(isStoreError(error)).toBe(true)
  })

  it.each([
    ['a code of the kernel', 'not-found'],
    ['a name every object has', 'toString'],
    ['free text', 'The store failed.'],
  ])('refuses %s with a TypeError', (_label, code) => {
    expect(() => storeError(code as StoreErrorCode)).toThrow(TypeError)
  })
})

describe('isStoreError', () => {
  it.each(RENDERINGS)('recognises a built %s', (code) => {
    expect(isStoreError(storeError(code))).toBe(true)
  })

  it('recognises a well-formed failure built by another copy of the package', () => {
    expect(isStoreError(lookAlike({ status: 503, code: 'store-busy', headers: RETRY_SOON }))).toBe(true)
  })

  it('recognises a code a later release added', () => {
    expect(isStoreError(lookAlike({ status: 504, code: 'store-timed-out', headers: {} }))).toBe(true)
  })

  it('refuses an HttpError that is no store error', () => {
    expect(isStoreError(httpError(503, 'store-busy', RETRY_SOON))).toBe(false)
  })

  it('refuses an HttpError whose store mark is not true', () => {
    expect(isStoreError(Object.defineProperty(httpError(503, 'store-busy'), BRAND, { value: 'yes' }))).toBe(false)
  })

  it('refuses an object with the store mark that is no HttpError', () => {
    expect(isStoreError({ [BRAND]: true, status: 503, code: 'store-busy', headers: {} })).toBe(false)
  })

  it.each([
    ['a free-text code', { status: 500, code: 'Database password is hunter2', headers: {} }],
    ['the status 200', { status: 200, code: 'store-failed', headers: {} }],
    ['no headers', { status: 500, code: 'store-failed' }],
  ])('refuses a marked object with %s', (_label, fields) => {
    expect(isStoreError(lookAlike(fields))).toBe(false)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'store-busy'],
    ['a number', 503],
    ['a plain Error', new Error('store-busy')],
  ])('refuses %s', (_label, value) => {
    expect(isStoreError(value)).toBe(false)
  })

  it('refuses, without throwing, an HttpError whose store mark cannot be read', () => {
    const hostile = Object.defineProperty(httpError(503, 'store-busy'), BRAND, {
      get: () => {
        throw new Error('unreadable')
      },
    })
    expect(isStoreError(hostile)).toBe(false)
  })

  it('refuses, without throwing, an object whose kernel mark cannot be read', () => {
    const hostile = Object.defineProperty({ [BRAND]: true, status: 503, code: 'store-busy', headers: {} }, HTTP_BRAND, {
      get: () => {
        throw new Error('unreadable')
      },
    })
    expect(isStoreError(hostile)).toBe(false)
  })
})
