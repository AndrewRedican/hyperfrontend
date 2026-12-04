import { describe, expect, it } from '@hyperfrontend/testing'
import { fileFailure, guarded, refuse, withDefaults } from './built-in-support'
import { isStoreError, storeError } from './store-error'

/**
 * Builds what a function of `node:fs` throws.
 *
 * @param code - Which failure the system reports, such as `ENOSPC`.
 * @returns An error that carries the code.
 */
const systemError = (code: string): Error => Object.assign(new Error(`${code}: the operation failed, open '/var/lib/app/file'`), { code })

/**
 * Reads the code an access is refused with.
 *
 * @param access - The call under test.
 * @returns The code of the store's failure it threw, or what else happened.
 */
const thrownCode = (access: () => unknown): string => {
  try {
    access()
  } catch (error) {
    return isStoreError(error) ? error.code : 'not a store error'
  }
  return 'returned'
}

describe('refuse', () => {
  it('throws the failure of the first problem among the checks', () => {
    expect(thrownCode(() => refuse(null, 'store-cursor-invalid', 'store-argument-invalid'))).toBe('store-cursor-invalid')
  })

  it('returns when every check passed', () => {
    expect(thrownCode(() => refuse(null, null))).toBe('returned')
  })
})

describe('fileFailure', () => {
  it.each(['ENOSPC', 'EDQUOT'])('maps %s to store-full', (code) => {
    expect(fileFailure(systemError(code)).code).toBe('store-full')
  })

  it.each(['EACCES', 'ENOTDIR', 'EIO', 'EXDEV'])('maps %s to store-failed', (code) => {
    expect(fileFailure(systemError(code)).code).toBe('store-failed')
  })

  it('maps an error without a code to store-failed', () => {
    expect(fileFailure(new Error('The append was cut short.')).code).toBe('store-failed')
  })

  it.each([null, undefined, 'text', 7])('maps the thrown value %s to store-failed', (thrown) => {
    expect(fileFailure(thrown).code).toBe('store-failed')
  })

  it('passes a failure of the store on as it is', () => {
    const corrupt = storeError('store-corrupt')
    expect(fileFailure(corrupt)).toBe(corrupt)
  })

  it('carries nothing of the message of the system', () => {
    expect(fileFailure(systemError('EACCES')).message).toBe('store-failed')
  })
})

describe('guarded', () => {
  it('returns what the access returned', () => {
    expect(guarded(() => 41)).toBe(41)
  })

  it('rethrows what the access threw as a failure of the store', () => {
    expect(
      thrownCode(() =>
        guarded(() => {
          throw systemError('ENOSPC')
        })
      )
    ).toBe('store-full')
  })
})

describe('withDefaults', () => {
  const defaults = { size: (): string => 'default size', read: (): string => 'default read' }

  it('uses every default when nothing was given', () => {
    const files = withDefaults(defaults, undefined)
    expect([files.size(), files.read()]).toEqual(['default size', 'default read'])
  })

  it('uses the function a caller replaced and the defaults for the rest', () => {
    const files = withDefaults(defaults, { read: () => 'replaced read' })
    expect([files.size(), files.read()]).toEqual(['default size', 'replaced read'])
  })

  it('uses the default for a function given as undefined', () => {
    expect(withDefaults(defaults, { read: undefined }).read()).toBe('default read')
  })

  it('leaves out a function the built-in does not know', () => {
    expect(Object.keys(withDefaults(defaults, { other: () => 'unknown' } as object))).toEqual(['size', 'read'])
  })
})
