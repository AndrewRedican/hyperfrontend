import type { Reader } from './readers'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asDuration, asList, asOrigin, asPort, asSecret, asText, asUrl } from './readers'

type Shape = Pick<Reader<unknown>, 'expected' | 'secret'> & Record<'frozen', boolean>

// note: A string no reader may ever hand back in an error: the readers refuse by returning nothing.
const MARKER = 'marker-7f3a9c'

/**
 * Describes a reader by what a declaration reads from it.
 *
 * @param reader - The reader under test.
 * @returns Its phrase, its secrecy and whether it is frozen.
 */
function shapeOf(reader: Reader<unknown>): Shape {
  return { expected: reader.expected, secret: reader.secret, frozen: Object.isFrozen(reader) }
}

describe('asPort', () => {
  it('describes a port above zero', () => {
    expect(shapeOf(asPort())).toEqual({ expected: 'an integer between 1 and 65535', secret: false, frozen: true })
  })

  it('describes a port that may be zero', () => {
    expect(shapeOf(asPort({ allowZero: true }))).toEqual({ expected: 'an integer between 0 and 65535', secret: false, frozen: true })
  })

  it('keeps zero out when the option is switched off', () => {
    expect(shapeOf(asPort({ allowZero: false }))).toEqual({ expected: 'an integer between 1 and 65535', secret: false, frozen: true })
  })

  it.each([
    ['1', 1],
    ['8080', 8080],
    ['65535', 65535],
  ])('reads %s', (raw: string, port: number) => {
    expect(asPort().read(raw)).toBe(port)
  })

  it.each([['0'], ['65536'], ['100000'], ['-1'], ['+1'], ['1.0'], ['1e3'], ['0x50'], ['080'], [' 80'], ['80 '], ['80\n'], ['']])(
    'refuses %p',
    (raw: string) => {
      expect(asPort().read(raw)).toBeUndefined()
    }
  )

  it('reads zero when zero is allowed', () => {
    expect(asPort({ allowZero: true }).read('0')).toBe(0)
  })

  it('still reads a port above zero when zero is allowed', () => {
    expect(asPort({ allowZero: true }).read('8080')).toBe(8080)
  })

  it.each([['00'], ['-0'], ['65536'], ['']])('refuses %p when zero is allowed', (raw: string) => {
    expect(asPort({ allowZero: true }).read(raw)).toBeUndefined()
  })
})

describe('the options of a reader with one switch', () => {
  it.each([
    ['asPort', (): unknown => asPort({ allowZeros: true } as never), '"allowZeros" is not an option.'],
    ['asUrl', (): unknown => asUrl({ allowHTTP: true } as never), '"allowHTTP" is not an option.'],
    ['asOrigin', (): unknown => asOrigin({ allowHTTP: true } as never), '"allowHTTP" is not an option.'],
  ])('refuses a member that is no option of %s by its name', (name, build, line) => {
    expect(build).toThrow(new TypeError(`Invalid ${name} options:\n  - ${line}`))
  })

  it.each([
    ['asPort', (): unknown => asPort({ allowZero: 'yes' } as never), '"allowZero" must be a boolean.'],
    ['asUrl', (): unknown => asUrl({ allowHttp: 1 } as never), '"allowHttp" must be a boolean.'],
    ['asOrigin', (): unknown => asOrigin({ allowHttp: null } as never), '"allowHttp" must be a boolean.'],
  ])('refuses a switch of %s that is no boolean', (name, build, line) => {
    expect(build).toThrow(new TypeError(`Invalid ${name} options:\n  - ${line}`))
  })

  it.each([
    ['asPort', (): unknown => asPort(true as never)],
    ['asUrl', (): unknown => asUrl('http' as never)],
    ['asOrigin', (): unknown => asOrigin([] as never)],
  ])('refuses options of %s that are no object', (name, build) => {
    expect(build).toThrow(new TypeError(`Invalid ${name} options:\n  - "options" must be an object.`))
  })

  it('reads a switch left undefined as off', () => {
    expect(asPort({ allowZero: undefined }).read('0')).toBeUndefined()
  })
})

describe('asUrl', () => {
  it('describes an https URL', () => {
    expect(shapeOf(asUrl())).toEqual({ expected: 'an https URL without credentials', secret: false, frozen: true })
  })

  it('describes a URL of either scheme', () => {
    expect(shapeOf(asUrl({ allowHttp: true }))).toEqual({
      expected: 'an http or https URL without credentials',
      secret: false,
      frozen: true,
    })
  })

  it('returns the normalised href of an https URL', () => {
    expect(asUrl().read('HTTPS://Issuer.Example')).toBe('https://issuer.example/')
  })

  it('keeps a path, a query and a fragment', () => {
    expect(asUrl().read('https://issuer.example/realms/main?audience=api#keys')).toBe(
      'https://issuer.example/realms/main?audience=api#keys'
    )
  })

  it.each([
    ['http://localhost:8080/', 'http://localhost:8080/'],
    ['http://127.0.0.1/', 'http://127.0.0.1/'],
    ['http://[::1]:3000/', 'http://[::1]:3000/'],
  ])('accepts plain http for the loopback host of %s', (raw: string, href: string) => {
    expect(asUrl().read(raw)).toBe(href)
  })

  it('refuses plain http for any other host', () => {
    expect(asUrl().read('http://example.com/')).toBeUndefined()
  })

  it('refuses plain http when the option is switched off', () => {
    expect(asUrl({ allowHttp: false }).read('http://example.com/')).toBeUndefined()
  })

  it('accepts plain http for any host when it is allowed', () => {
    expect(asUrl({ allowHttp: true }).read('http://example.com/')).toBe('http://example.com/')
  })

  it('still accepts https when plain http is allowed', () => {
    expect(asUrl({ allowHttp: true }).read('https://example.com/')).toBe('https://example.com/')
  })

  it.each([['https://user:pass@example.com/'], ['https://user@example.com/'], ['https://:pass@example.com/']])(
    'refuses the credentials of %s',
    (raw: string) => {
      expect(asUrl().read(raw)).toBeUndefined()
    }
  )

  it.each([['ftp://example.com/'], ['file:///etc/passwd'], ['javascript:alert(1)']])('refuses the scheme of %s', (raw: string) => {
    expect(asUrl({ allowHttp: true }).read(raw)).toBeUndefined()
  })

  it.each([[`not a url ${MARKER}`], ['/relative/path'], ['example.com'], ['']])('refuses %p without throwing', (raw: string) => {
    expect(asUrl().read(raw)).toBeUndefined()
  })
})

describe('asOrigin', () => {
  it('describes an https origin', () => {
    expect(shapeOf(asOrigin())).toEqual({ expected: 'an https origin (scheme, host and optional port)', secret: false, frozen: true })
  })

  it('describes an origin of either scheme', () => {
    expect(shapeOf(asOrigin({ allowHttp: true }))).toEqual({
      expected: 'an http or https origin (scheme, host and optional port)',
      secret: false,
      frozen: true,
    })
  })

  it('returns the origin as written', () => {
    expect(asOrigin().read('https://site.example')).toBe('https://site.example')
  })

  it('returns the origin without a trailing slash', () => {
    expect(asOrigin().read('https://site.example/')).toBe('https://site.example')
  })

  it('keeps a port that is not the default', () => {
    expect(asOrigin().read('https://site.example:8443')).toBe('https://site.example:8443')
  })

  it('drops the default port', () => {
    expect(asOrigin().read('https://site.example:443')).toBe('https://site.example')
  })

  it.each([
    ['https://site.example/app'],
    ['https://site.example/?page=1'],
    ['https://site.example/#top'],
    ['https://site.example/?'],
    ['https://site.example/#'],
  ])('refuses %s, which is more than an origin', (raw: string) => {
    expect(asOrigin().read(raw)).toBeUndefined()
  })

  it('accepts plain http for a loopback host', () => {
    expect(asOrigin().read('http://localhost:5173')).toBe('http://localhost:5173')
  })

  it('refuses plain http for any other host', () => {
    expect(asOrigin().read('http://site.example')).toBeUndefined()
  })

  it('accepts plain http for any host when it is allowed', () => {
    expect(asOrigin({ allowHttp: true }).read('http://site.example')).toBe('http://site.example')
  })

  it('refuses credentials', () => {
    expect(asOrigin().read('https://user:pass@site.example')).toBeUndefined()
  })

  it.each([[`not an origin ${MARKER}`], ['']])('refuses %p without throwing', (raw: string) => {
    expect(asOrigin().read(raw)).toBeUndefined()
  })

  it.each([['https://*.site.example'], ['https://%2A.site.example']])(
    'refuses %s, whose host holds a "*" no browser sends',
    (raw: string) => {
      expect(asOrigin().read(raw)).toBeUndefined()
    }
  )
})

describe('asDuration', () => {
  it('describes a duration', () => {
    expect(shapeOf(asDuration())).toEqual({ expected: 'a duration such as 250ms, 30s, 5m or 1h', secret: false, frozen: true })
  })

  it.each([
    ['250ms', 250],
    ['30s', 30000],
    ['5m', 300000],
    ['1h', 3600000],
    ['0s', 0],
    ['999999999999999ms', 999999999999999],
  ])('reads %s as milliseconds', (raw: string, milliseconds: number) => {
    expect(asDuration().read(raw)).toBe(milliseconds)
  })

  it.each([['30'], ['1d'], ['1.5s'], ['-1s'], ['01s'], [' 1s'], ['1s '], ['1S'], ['s'], ['1000000000000000ms'], ['']])(
    'refuses %p',
    (raw: string) => {
      expect(asDuration().read(raw)).toBeUndefined()
    }
  )

  it('refuses a product past the safe integer range', () => {
    expect(asDuration().read('999999999999999h')).toBeUndefined()
  })
})

describe('asDuration, with bounds', () => {
  it.each([
    ['no bound', {}],
    ['a minimum of zero', { minMs: 0 }],
    ['bounds that are undefined', { minMs: undefined, maxMs: undefined }],
    ['a maximum of the largest safe integer', { maxMs: Number.MAX_SAFE_INTEGER }],
  ])('describes a duration as it does without options, given %s', (_title, options) => {
    expect(shapeOf(asDuration(options))).toEqual({ expected: 'a duration such as 250ms, 30s, 5m or 1h', secret: false, frozen: true })
  })

  it('describes a duration with a minimum', () => {
    expect(shapeOf(asDuration({ minMs: 1 }))).toEqual({
      expected: 'a duration of at least 1ms such as 250ms, 30s, 5m or 1h',
      secret: false,
      frozen: true,
    })
  })

  it('describes a duration with a maximum', () => {
    expect(shapeOf(asDuration({ maxMs: 3600000 }))).toEqual({
      expected: 'a duration of at most 1h such as 250ms, 30s, 5m or 1h',
      secret: false,
      frozen: true,
    })
  })

  it('describes a duration with a minimum and a maximum', () => {
    expect(shapeOf(asDuration({ minMs: 1, maxMs: 31622400000 }))).toEqual({
      expected: 'a duration from 1ms to 8784h such as 250ms, 30s, 5m or 1h',
      secret: false,
      frozen: true,
    })
  })

  it('names the maximum alone beside a minimum of zero', () => {
    expect(asDuration({ minMs: 0, maxMs: 30000 }).expected).toBe('a duration of at most 30s such as 250ms, 30s, 5m or 1h')
  })

  it('names a range whose two ends are the same', () => {
    expect(asDuration({ minMs: 5000, maxMs: 5000 }).expected).toBe('a duration from 5s to 5s such as 250ms, 30s, 5m or 1h')
  })

  it.each([
    [1, '1ms'],
    [999, '999ms'],
    [1000, '1s'],
    [1500, '1500ms'],
    [59000, '59s'],
    [60000, '1m'],
    [90000, '90s'],
    [3540000, '59m'],
    [3600000, '1h'],
    [5400000, '90m'],
    [31622400000, '8784h'],
  ])('writes a bound of %d milliseconds as %s, the largest unit that divides it', (minMs: number, written: string) => {
    expect(asDuration({ minMs }).expected).toBe(`a duration of at least ${written} such as 250ms, 30s, 5m or 1h`)
  })

  it('writes a maximum of zero in milliseconds', () => {
    expect(asDuration({ maxMs: 0 }).expected).toBe('a duration of at most 0ms such as 250ms, 30s, 5m or 1h')
  })

  it.each([
    ['exactly the minimum', '30s', 30000],
    ['the minimum in another unit', '30000ms', 30000],
    ['more than the minimum', '1h', 3600000],
    ['the longest duration that can be written', '999999999999999ms', 999999999999999],
  ])('reads %s under a minimum alone', (_title, raw, milliseconds) => {
    expect(asDuration({ minMs: 30000 }).read(raw)).toBe(milliseconds)
  })

  it.each([
    ['one millisecond below the minimum', '29999ms'],
    ['zero', '0s'],
    ['a product past the safe integer range', '999999999999999h'],
    ['a duration without its unit', '30000'],
  ])('refuses %s under a minimum alone', (_title, raw) => {
    expect(asDuration({ minMs: 30000 }).read(raw)).toBeUndefined()
  })

  it.each([
    ['exactly the maximum', '5m', 300000],
    ['the maximum in another unit', '300s', 300000],
    ['less than the maximum', '250ms', 250],
    ['zero', '0ms', 0],
  ])('reads %s under a maximum alone', (_title, raw, milliseconds) => {
    expect(asDuration({ maxMs: 300000 }).read(raw)).toBe(milliseconds)
  })

  it.each([
    ['one millisecond above the maximum', '300001ms'],
    ['the next whole unit above the maximum', '6m'],
    ['a product past the safe integer range', '999999999999999h'],
    ['a duration without its unit', '300'],
  ])('refuses %s under a maximum alone', (_title, raw) => {
    expect(asDuration({ maxMs: 300000 }).read(raw)).toBeUndefined()
  })

  it.each([
    ['exactly the minimum', '1ms', 1],
    ['a duration between the two', '1h', 3600000],
    ['exactly the maximum', '8784h', 31622400000],
    ['the maximum in milliseconds', '31622400000ms', 31622400000],
  ])('reads %s under both bounds', (_title, raw, milliseconds) => {
    expect(asDuration({ minMs: 1, maxMs: 31622400000 }).read(raw)).toBe(milliseconds)
  })

  it.each([
    ['one millisecond below the minimum', '0ms'],
    ['zero in another unit', '0h'],
    ['one millisecond above the maximum', '31622400001ms'],
    ['the next whole unit above the maximum', '8785h'],
    ['a duration without its unit', '30'],
    ['nothing', ''],
  ])('refuses %s under both bounds', (_title, raw) => {
    expect(asDuration({ minMs: 1, maxMs: 31622400000 }).read(raw)).toBeUndefined()
  })

  it('reads the one duration a range of one admits', () => {
    expect(asDuration({ minMs: 5000, maxMs: 5000 }).read('5s')).toBe(5000)
  })

  it('reads zero alone under a maximum of zero', () => {
    const reader = asDuration({ maxMs: 0 })
    expect({ zero: reader.read('0ms'), one: reader.read('1ms') }).toEqual({ zero: 0, one: undefined })
  })

  it('refuses the longest duration that can be written under a minimum of the largest safe integer', () => {
    expect(asDuration({ minMs: Number.MAX_SAFE_INTEGER }).read('999999999999999ms')).toBeUndefined()
  })

  it.each([[-1], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY], [Number.MAX_SAFE_INTEGER + 1], ['1']])(
    'throws at the call for a minimum of %p',
    (minMs: unknown) => {
      expect(() => asDuration({ minMs: minMs as number })).toThrow({
        name: 'TypeError',
        message: 'Invalid asDuration options:\n  - "minMs" must be a non-negative safe integer.',
      })
    }
  )

  it.each([[-1], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY], [Number.MAX_SAFE_INTEGER + 1], ['1']])(
    'throws at the call for a maximum of %p',
    (maxMs: unknown) => {
      expect(() => asDuration({ maxMs: maxMs as number })).toThrow({
        name: 'TypeError',
        message: 'Invalid asDuration options:\n  - "maxMs" must be a non-negative safe integer.',
      })
    }
  )

  it('names both bounds when neither is valid, and does not compare them', () => {
    expect(() => asDuration({ minMs: -1, maxMs: -2 })).toThrow({
      name: 'TypeError',
      message:
        'Invalid asDuration options:\n  - "minMs" must be a non-negative safe integer.\n  - "maxMs" must be a non-negative safe integer.',
    })
  })

  it('throws at the call for a minimum above the maximum', () => {
    expect(() => asDuration({ minMs: 2, maxMs: 1 })).toThrow({
      name: 'TypeError',
      message: 'Invalid asDuration options:\n  - "minMs" must not exceed "maxMs".',
    })
  })

  it('refuses a member that is no option by its name', () => {
    expect(() => asDuration({ minMs: 1, maxMS: 60000 } as never)).toThrow(
      new TypeError('Invalid asDuration options:\n  - "maxMS" is not an option.')
    )
  })

  it('refuses options that are no object', () => {
    expect(() => asDuration(60000 as never)).toThrow(new TypeError('Invalid asDuration options:\n  - "options" must be an object.'))
  })
})

describe('asSecret', () => {
  it('describes a secret of sixteen characters', () => {
    expect(shapeOf(asSecret())).toEqual({ expected: 'a secret of at least 16 characters', secret: true, frozen: true })
  })

  it('describes a secret of the given length', () => {
    expect(shapeOf(asSecret({ minLength: 32 }))).toEqual({ expected: 'a secret of at least 32 characters', secret: true, frozen: true })
  })

  it('wraps sixteen characters', () => {
    expect(asSecret().read('0123456789abcdef')?.reveal()).toBe('0123456789abcdef')
  })

  it('hands back a value that prints the mask', () => {
    expect(String(asSecret().read(`${MARKER}-0123456789`))).toBe('[secret]')
  })

  it('refuses fifteen characters', () => {
    expect(asSecret().read('0123456789abcde')).toBeUndefined()
  })

  it('refuses the empty string', () => {
    expect(asSecret().read('')).toBeUndefined()
  })

  it('accepts a shorter secret under a lower minimum', () => {
    expect(asSecret({ minLength: 4 }).read('abcd')?.reveal()).toBe('abcd')
  })

  it('refuses a secret one character short of a higher minimum', () => {
    expect(asSecret({ minLength: 32 }).read('0123456789abcdef0123456789abcde')).toBeUndefined()
  })

  it.each([[0], [1.5], [-1], [Number.NaN], [Number.POSITIVE_INFINITY], ['16']])(
    'throws at the call for a minimum of %p',
    (minLength: unknown) => {
      expect(() => asSecret({ minLength: minLength as number })).toThrow({
        name: 'TypeError',
        message: 'Invalid asSecret options:\n  - "minLength" must be a positive integer.',
      })
    }
  )

  it('refuses a member that is no option by its name', () => {
    expect(() => asSecret({ minlength: 32 } as never)).toThrow(
      new TypeError('Invalid asSecret options:\n  - "minlength" is not an option.')
    )
  })

  it('refuses options that are no object', () => {
    expect(() => asSecret(32 as never)).toThrow(new TypeError('Invalid asSecret options:\n  - "options" must be an object.'))
  })
})

describe('asText', () => {
  it('describes any text', () => {
    expect(shapeOf(asText())).toEqual({ expected: 'non-empty text', secret: false, frozen: true })
  })

  it('returns the text untrimmed', () => {
    expect(asText().read('  hello world \n')).toBe('  hello world \n')
  })

  it('refuses the empty string', () => {
    expect(asText().read('')).toBeUndefined()
  })
})

describe('asList', () => {
  it('describes a list by what each entry expected, and is no secret when its element is none', () => {
    expect(shapeOf(asList(asOrigin()))).toEqual({
      expected: 'a comma-separated list, each entry an https origin (scheme, host and optional port)',
      secret: false,
      frozen: true,
    })
  })

  it('is a secret when its element is one', () => {
    expect(shapeOf(asList(asSecret()))).toEqual({
      expected: 'a comma-separated list, each entry a secret of at least 16 characters',
      secret: true,
      frozen: true,
    })
  })

  it('reads one entry as a list of one', () => {
    expect(asList(asOrigin()).read('https://site.example')).toEqual(['https://site.example'])
  })

  it('reads the entries in the order written, each by the reader of the element', () => {
    expect(asList(asDuration()).read('30s,250ms,1h')).toEqual([30000, 250, 3600000])
  })

  it('keeps an entry that is repeated', () => {
    expect(asList(asPort()).read('8080,8080')).toEqual([8080, 8080])
  })

  it('trims the white space around each entry before it is read', () => {
    expect(asList(asOrigin()).read(' https://a.example ,\thttps://b.example\n')).toEqual(['https://a.example', 'https://b.example'])
  })

  it('hands the reader of the element each entry trimmed', () => {
    const entries: string[] = []
    asList({ expected: 'anything', secret: false, read: (raw) => entries.push(raw) }).read(' a , b,c ')
    expect(entries).toEqual(['a', 'b', 'c'])
  })

  it('returns a frozen array', () => {
    expect(Object.isFrozen(asList(asPort()).read('8080,9090'))).toBe(true)
  })

  it('wraps each entry of a list of secrets', () => {
    const secrets = asList(asSecret({ minLength: 4 })).read('first-key,second-key') ?? []
    expect([`${secrets[0]}`, secrets.map((secret) => secret.reveal())]).toEqual(['[secret]', ['first-key', 'second-key']])
  })

  it.each([
    ['a trailing comma', 'https://a.example,'],
    ['a leading comma', ',https://a.example'],
    ['a doubled comma', 'https://a.example,,https://b.example'],
    ['spaces alone', '   '],
    ['an entry of spaces alone', 'https://a.example, ,https://b.example'],
    ['nothing', ''],
  ])('refuses %s', (_title, raw) => {
    expect(asList(asOrigin()).read(raw)).toBeUndefined()
  })

  it('refuses the whole value for one entry its element refuses', () => {
    expect(asList(asOrigin()).read('https://a.example,http://b.example,https://c.example')).toBeUndefined()
  })

  it('stops at the first entry its element refuses', () => {
    const entries: string[] = []
    const element: Reader<string> = {
      expected: 'the letter a',
      secret: false,
      read: (raw) => (entries.push(raw) && raw === 'a' ? raw : undefined),
    }
    asList(element).read('a,b,a')
    expect(entries).toEqual(['a', 'b'])
  })

  it('refuses the whole value when its element throws for an entry, and drops what was thrown', () => {
    const element: Reader<string> = {
      expected: 'anything',
      secret: false,
      read: (raw) => {
        throw new Error(`cannot read ${raw}`)
      },
    }
    expect(asList(element).read(MARKER)).toBeUndefined()
  })

  it('refuses the whole value when its element returns a promise for an entry', () => {
    const element = { expected: 'anything', secret: false, read: (raw: string) => Promise.resolve(raw) } as unknown as Reader<string>
    expect(asList(element).read('a,b')).toBeUndefined()
  })

  it('leaves no unhandled rejection when the promise its element returned rejects', async () => {
    const element = {
      expected: 'anything',
      secret: false,
      read: (raw: string) => Promise.reject(new Error(`cannot read ${raw}`)),
    } as unknown as Reader<string>
    asList(element).read(MARKER)
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await new Promise<void>((resolve) => setImmediate(resolve))).toBeUndefined()
  })

  it('keeps a value that is falsy but not undefined', () => {
    const element: Reader<number> = { expected: 'a digit', secret: false, read: (raw) => Number(raw) }
    expect(asList(element).read('0,1')).toEqual([0, 1])
  })

  it('splits a value its element would have read whole when that value holds a comma', () => {
    expect(asList(asText()).read('a,b')).toEqual(['a', 'b'])
  })

  it('nests: a list of lists reads each entry as a list of one', () => {
    expect(asList(asList(asPort())).read('8080,9090')).toEqual([[8080], [9090]])
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a function', () => 'a'],
    ['a reader whose phrase is no string', { expected: 7, secret: false, read: () => 'a' }],
    ['a reader whose secrecy is no boolean', { expected: 'anything', secret: 'no', read: () => 'a' }],
    ['a reader whose read is no function', { expected: 'anything', secret: false, read: 'a' }],
  ])('throws a TypeError at construction for %s', (_title, element) => {
    expect(() => asList(element as unknown as Reader<string>)).toThrow(
      new TypeError('asList: the element must be a reader, with a string "expected", a boolean "secret" and a function "read".')
    )
  })
})
