import type { CookieShape } from './cookies'
import { describe, expect, it } from '@hyperfrontend/testing'
import { clearCookie, cookieLineName, cookieName, fitsCookie, readCookie, writeCookie } from './cookies'

const NAME = '__Host-session'
const LAX: CookieShape = { name: NAME, sameSite: 'lax', insecure: false }

describe('cookieName', () => {
  it('puts the host prefix in front of a name', () => {
    expect(cookieName('session', false)).toBe('__Host-session')
  })

  it('leaves the prefix out of an insecure cookie', () => {
    expect(cookieName('sign-in', true)).toBe('sign-in')
  })
})

describe('readCookie', () => {
  it('finds nothing in an absent header', () => {
    expect(readCookie(undefined, NAME)).toEqual({ state: 'none', value: '' })
  })

  it('finds nothing in an empty header', () => {
    expect(readCookie('', NAME)).toEqual({ state: 'none', value: '' })
  })

  it('reads the one pair of a header', () => {
    expect(readCookie(`${NAME}=AQEC`, NAME)).toEqual({ state: 'found', value: 'AQEC' })
  })

  it('reads the name among others', () => {
    expect(readCookie(`theme=dark; ${NAME}=AQEC; lang=es`, NAME)).toEqual({ state: 'found', value: 'AQEC' })
  })

  it('trims spaces and tabs around a part', () => {
    expect(readCookie(`theme=dark;\t ${NAME}=AQEC \t;lang=es`, NAME)).toEqual({ state: 'found', value: 'AQEC' })
  })

  it('refuses a value that holds an equals sign', () => {
    expect(readCookie(`${NAME}=AQ=EC`, NAME)).toEqual({ state: 'malformed', value: '' })
  })

  it('does not count a cookie whose name the name is a prefix of', () => {
    expect(readCookie(`${NAME}-old=AQEC`, NAME)).toEqual({ state: 'none', value: '' })
  })

  it('does not count a cookie whose name ends with the name', () => {
    expect(readCookie(`x${NAME}=AQEC`, NAME)).toEqual({ state: 'none', value: '' })
  })

  it('does not count a part without an equals sign', () => {
    expect(readCookie(NAME, NAME)).toEqual({ state: 'none', value: '' })
  })

  it('compares the name exactly, case included', () => {
    expect(readCookie('__host-session=AQEC', NAME)).toEqual({ state: 'none', value: '' })
  })

  it('reports two pairs of the name', () => {
    expect(readCookie(`${NAME}=AQEC; ${NAME}=AQED`, NAME)).toEqual({ state: 'duplicate', value: '' })
  })

  it('reports two pairs of the name even when both are empty', () => {
    expect(readCookie(`${NAME}=; ${NAME}=`, NAME)).toEqual({ state: 'duplicate', value: '' })
  })

  it('refuses an empty value', () => {
    expect(readCookie(`${NAME}=`, NAME)).toEqual({ state: 'malformed', value: '' })
  })

  it('reads a value of 4096 characters', () => {
    expect(readCookie(`${NAME}=${'A'.repeat(4096)}`, NAME).state).toBe('found')
  })

  it('refuses a value of 4097 characters', () => {
    expect(readCookie(`${NAME}=${'A'.repeat(4097)}`, NAME)).toEqual({ state: 'malformed', value: '' })
  })

  it('refuses a value outside the alphabet', () => {
    expect(readCookie(`${NAME}=AQ+C`, NAME)).toEqual({ state: 'malformed', value: '' })
  })

  it('refuses a quoted value', () => {
    expect(readCookie(`${NAME}="AQEC"`, NAME)).toEqual({ state: 'malformed', value: '' })
  })

  it('freezes what it returns', () => {
    expect(Object.isFrozen(readCookie(`${NAME}=AQEC`, NAME))).toBe(true)
  })
})

describe('writeCookie', () => {
  it('writes the exact line of a lax cookie', () => {
    expect(writeCookie(LAX, 'AQEC', 3600000)).toBe('__Host-session=AQEC; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax')
  })

  it('writes the exact line of a strict cookie', () => {
    expect(writeCookie({ ...LAX, sameSite: 'strict' }, 'AQEC', 3600000)).toBe(
      '__Host-session=AQEC; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict'
    )
  })

  it('leaves Secure out of an insecure lax cookie', () => {
    expect(writeCookie({ name: 'session', sameSite: 'lax', insecure: true }, 'AQEC', 3600000)).toBe(
      'session=AQEC; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax'
    )
  })

  it('leaves Secure out of an insecure strict cookie', () => {
    expect(writeCookie({ name: 'session', sameSite: 'strict', insecure: true }, 'AQEC', 3600000)).toBe(
      'session=AQEC; Path=/; Max-Age=3600; HttpOnly; SameSite=Strict'
    )
  })

  it('rounds a lifetime of 1500 ms up to 2 seconds', () => {
    expect(writeCookie(LAX, 'AQEC', 1500)).toContain('; Max-Age=2;')
  })

  it('rounds a lifetime of 1 ms up to 1 second', () => {
    expect(writeCookie(LAX, 'AQEC', 1)).toContain('; Max-Age=1;')
  })

  it('writes a lifetime of whole seconds as it is', () => {
    expect(writeCookie(LAX, 'AQEC', 600000)).toContain('; Max-Age=600;')
  })

  it('never writes a Max-Age below 1 for a lifetime that has run out', () => {
    expect(writeCookie(LAX, 'AQEC', -2500)).toContain('; Max-Age=1;')
  })

  it('never writes Domain or Expires', () => {
    expect(/Domain|Expires/i.test(writeCookie(LAX, 'AQEC', 3600000))).toBe(false)
  })
})

describe('clearCookie', () => {
  it('writes the same attributes with an empty value and Max-Age=0', () => {
    expect(clearCookie(LAX)).toBe('__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax')
  })

  it('clears an insecure strict cookie under its own attributes', () => {
    expect(clearCookie({ name: 'sign-in', sameSite: 'strict', insecure: true })).toBe(
      'sign-in=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'
    )
  })
})

describe('cookieLineName', () => {
  it('reads the name of a line that sets a value', () => {
    expect(cookieLineName(writeCookie(LAX, 'AQEC', 3600000))).toBe(NAME)
  })

  it('reads the name of a clearing line', () => {
    expect(cookieLineName(clearCookie(LAX))).toBe(NAME)
  })

  it('reads a line without an equals sign as its own name', () => {
    expect(cookieLineName('flag')).toBe('flag')
  })
})

describe('fitsCookie', () => {
  it('accepts a line of 4096 bytes', () => {
    expect(fitsCookie('a'.repeat(4096))).toBe(true)
  })

  it('refuses a line of 4097 bytes', () => {
    expect(fitsCookie('a'.repeat(4097))).toBe(false)
  })

  it('counts bytes and not characters', () => {
    expect(fitsCookie('é'.repeat(2049))).toBe(false)
  })
})
