import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { RecordingContext } from './__test-utils__/requests'
import type { RegistryTokenOptions, TokenRegistry } from './registry-token'
import type { Authenticator, IdentifiedReading } from './types'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { httpError } from '../service/http-error'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { registryToken } from './registry-token'

/** A registry-token authenticator under test with everything a spec drives it by. */
interface Bench {
  /** The authenticator. */
  readonly authenticator: Authenticator
  /** The clock expiry is read on. */
  readonly clock: HandClock
  /** The arguments of every `find` call. */
  readonly finds: unknown[][]
  /** The arguments of every `resolve` call. */
  readonly resolves: unknown[][]
}

/** What a spec changes about the registry a bench builds. */
interface BenchOptions {
  /** How the token arrives; `Bearer` when omitted. */
  readonly scheme?: 'Basic' | 'Bearer'
  /** What every token starts with; `hfp_` when omitted. */
  readonly prefix?: string
  /** What `find` returns, or a function it runs; a sound record without an expiry when omitted. */
  readonly found?: unknown
  /** What `resolve` returns, or a function it runs; a sound owner when omitted. */
  readonly owner?: unknown
}

// note: A token derived from a label, so that none is written anywhere: the prefix and 43 characters of the base64url alphabet.
const TOKEN = `hfp_${createHash('sha256').update('token-a').digest('base64url')}`
const DIGEST = createHash('sha256').update(TOKEN).digest('hex')

const RECORD = { id: 'pat-7', issuer: 'https://issuer.example', subject: 'u-1', scopes: ['repo:read'], expiresAt: null }
const OWNER = { tenant: 'acme', roles: ['developer'] }
const UNKNOWN = { outcome: 'refused', status: 401, code: 'registry-token-unknown' }
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const INVALID = { status: 500, code: 'lookup-invalid' }

/**
 * Builds the authenticator over a registry that answers from the options and keeps what it was asked.
 *
 * @param options - What the spec changes; nothing when omitted.
 * @returns The authenticator, the clock and the calls.
 */
const bench = (options: BenchOptions = {}): Bench => {
  const clock = handClock()
  const finds: unknown[][] = []
  const resolves: unknown[][] = []
  const answer = (value: unknown): unknown => (typeof value === 'function' ? (value as () => unknown)() : value)
  const registry = {
    find: (...given: unknown[]) => {
      finds.push(given)
      return answer('found' in options ? options.found : RECORD)
    },
    resolve: (...given: unknown[]) => {
      resolves.push(given)
      return answer('owner' in options ? options.owner : OWNER)
    },
  } as unknown as TokenRegistry
  return {
    authenticator: registryToken(registry, { scheme: options.scheme ?? 'Bearer', prefix: options.prefix ?? 'hfp_' }, { clock }),
    clock,
    finds,
    resolves,
  }
}

/**
 * Writes the `Authorization` header git sends: Basic over a user name, a colon and the token as password.
 *
 * @param text - The text before it is encoded, usually `user:token`.
 * @returns The header's value.
 */
const basic = (text: string | Buffer): string => `Basic ${Buffer.from(text).toString('base64')}`

/**
 * Builds a request with headers.
 *
 * @param headers - The request headers, names in lower case.
 * @returns The request.
 */
const carrying = (headers: Record<string, string>): ReturnType<typeof requestFor> => requestFor('GET', '/repo.git/info/refs', headers)

/**
 * Reads a request and settles the outcome into what a spec asserts on.
 *
 * @param subject - The bench.
 * @param headers - The request headers.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns The reading, or the status and code the read rejected with.
 */
const readWith = (subject: Bench, headers: Record<string, string>, context: RecordingContext = recordingContext()): Promise<unknown> =>
  Promise.resolve(subject.authenticator.read(carrying(headers), context)).then(
    (reading) => reading,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('registryToken, its options', () => {
  const REGISTRY: TokenRegistry = { find: () => null, resolve: () => null }

  /**
   * Builds the authenticator from arguments no compiler has seen and gives back the lines of the error it threw.
   *
   * @param registry - The registry as a caller without types would write it.
   * @param options - The options as a caller without types would write them.
   * @returns The problem lines, without their indent, or `null` when the authenticator was built.
   */
  const problems = (registry: unknown, options: unknown): string[] | null => {
    try {
      registryToken(registry as TokenRegistry, options as RegistryTokenOptions, { clock: handClock() })
      return null
    } catch (error) {
      return (error as Error).message
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.slice(4))
    }
  }

  it('builds an explicit authenticator named token that reads Authorization', () => {
    const { name, ambient, authorization } = registryToken(REGISTRY, { scheme: 'Basic', prefix: 'hfp_' })
    expect({ name, ambient, authorization }).toEqual({ name: 'token', ambient: false, authorization: true })
  })

  it('freezes the authenticator', () => {
    expect(Object.isFrozen(bench().authenticator)).toBe(true)
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      registryToken(REGISTRY, undefined as unknown as RegistryTokenOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid registryToken options:\n  - "options" must be an object.',
    })
  })

  it('refuses an option it does not know, such as the scheme under a mistyped name', () => {
    expect(problems(REGISTRY, { scheme: 'Basic', prefix: 'hfp_', Scheme: 'Bearer' })).toEqual(['"Scheme" is not an option.'])
  })

  for (const [label, registry, lines] of [
    ['without find', { resolve: () => null }, ['"registry.find" must be a function.']],
    ['without resolve', { find: () => null }, ['"registry.resolve" must be a function.']],
    ['that is null', null, ['"registry.find" must be a function.', '"registry.resolve" must be a function.']],
    ['that is a function', () => null, ['"registry.find" must be a function.', '"registry.resolve" must be a function.']],
  ] as const) {
    it(`refuses a registry ${label}`, () => {
      expect(problems(registry, { scheme: 'Bearer', prefix: 'hfp_' })).toEqual(lines)
    })
  }

  for (const scheme of ['basic', 'Digest', undefined, 7]) {
    it(`refuses the scheme ${JSON.stringify(scheme)}`, () => {
      expect(problems(REGISTRY, { scheme, prefix: 'hfp_' })).toEqual(['"scheme" must be "Basic" or "Bearer".'])
    })
  }

  for (const prefix of ['hfp', 'h_', 'Hfp_', '1fp_', 'hf-p_', `${'h'.repeat(16)}_`, 'hfp__', '', undefined, 7]) {
    it(`refuses the prefix ${JSON.stringify(prefix)}`, () => {
      expect(problems(REGISTRY, { scheme: 'Bearer', prefix })).toEqual([
        '"prefix" must be a lower-case letter, 1 to 14 lower-case letters or digits, and "_".',
      ])
    })
  }

  for (const prefix of ['hf_', 'h2_', `${'h'.repeat(15)}_`]) {
    it(`accepts the prefix ${prefix}`, () => {
      expect(problems(REGISTRY, { scheme: 'Bearer', prefix })).toBeNull()
    })
  }

  it('refuses a clock that does not read Unix time', () => {
    let thrown: unknown
    try {
      registryToken(REGISTRY, { scheme: 'Bearer', prefix: 'hfp_' }, { clock: { ...handClock(), now: () => 5000 } })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('Invalid registryToken options:\n  - "clock.now()" must be Unix time in milliseconds.')
  })

  it('lists every problem in the stated order, with nothing of a value that was given', () => {
    expect(problems({ find: 'marker-value-given' }, { scheme: 'marker-value-given', prefix: 'marker-value-given' })).toEqual([
      '"registry.find" must be a function.',
      '"registry.resolve" must be a function.',
      '"scheme" must be "Basic" or "Bearer".',
      '"prefix" must be a lower-case letter, 1 to 14 lower-case letters or digits, and "_".',
    ])
  })
})

describe('registryToken, what it claims', () => {
  for (const [label, headers, claimed] of [
    ['a Bearer header whose credentials start with the prefix', { authorization: `Bearer ${TOKEN}` }, true],
    ['a bearer header in lower case', { authorization: `bearer ${TOKEN}` }, true],
    ['a Bearer header with the prefix and nothing sound after it', { authorization: 'Bearer hfp_x' }, true],
    ['a Bearer header without the prefix', { authorization: 'Bearer ghp_0123456789abcdefghij' }, false],
    ['a signed token', { authorization: 'Bearer eyJhbGciOiJFUzI1NiJ9.e30.c2ln' }, false],
    ['a Basic header', { authorization: basic(`x:${TOKEN}`) }, false],
    ['a Bearer header without credentials', { authorization: 'Bearer' }, false],
    ['a request without the header', {}, false],
  ] as const) {
    it(`${claimed ? 'claims' : 'does not claim'} ${label} under the scheme Bearer`, () => {
      expect(bench({ scheme: 'Bearer' }).authenticator.claims(carrying(headers))).toBe(claimed)
    })
  }

  for (const [label, headers, claimed] of [
    ['a Basic header that carries a token', { authorization: basic(`x:${TOKEN}`) }, true],
    ['a basic header in lower case', { authorization: basic(`x:${TOKEN}`).replace('Basic', 'basic') }, true],
    ['a Basic header that carries a password of another kind', { authorization: basic('user:password') }, true],
    ['a Basic header that is not base64', { authorization: 'Basic !!!' }, true],
    ['a Basic header without credentials', { authorization: 'Basic' }, true],
    ['a Bearer header with the prefix', { authorization: `Bearer ${TOKEN}` }, false],
    ['a request without the header', {}, false],
  ] as const) {
    it(`${claimed ? 'claims' : 'does not claim'} ${label} under the scheme Basic`, () => {
      expect(bench({ scheme: 'Basic' }).authenticator.claims(carrying(headers))).toBe(claimed)
    })
  }

  it('asks the registry nothing for a claim', () => {
    const subject = bench()
    subject.authenticator.claims(carrying({ authorization: `Bearer ${TOKEN}` }))
    expect(subject.finds).toEqual([])
  })
})

describe('registryToken, a token under the scheme Bearer', () => {
  it.each([
    ['the shortest token under a short prefix', 'hf_', 20],
    ['the longest token under the longest prefix', `${'h'.repeat(15)}_`, 200],
  ])('identifies the caller of %s', async (_label, prefix, length) => {
    const reading = await readWith(bench({ prefix }), { authorization: `Bearer ${prefix}${'a'.repeat(length)}` })
    expect(reading).toEqual(expect.objectContaining({ outcome: 'identified' }))
  })

  it('identifies the person who made the token, with the record as credential and the owner as tenant and roles', async () => {
    expect(await readWith(bench(), { authorization: `Bearer ${TOKEN}` })).toStrictEqual({
      outcome: 'identified',
      principal: {
        issuer: 'https://issuer.example',
        subject: 'u-1',
        tenant: 'acme',
        roles: ['developer'],
        credential: { kind: 'token', id: 'pat-7', scopes: ['repo:read'], via: null },
      },
    })
  })

  it('freezes the reading, the principal, its roles and its credential', async () => {
    const reading = (await readWith(bench(), { authorization: `Bearer ${TOKEN}` })) as IdentifiedReading
    const { principal } = reading
    expect(
      [reading, principal, principal.roles, principal.credential, principal.credential.scopes].map((part) => Object.isFrozen(part))
    ).toEqual([true, true, true, true, true])
  })

  it('asks find for the lower-case hexadecimal SHA-256 of the token, with the context', async () => {
    const subject = bench()
    const context = recordingContext()
    await readWith(subject, { authorization: `Bearer ${TOKEN}` }, context)
    expect(subject.finds).toEqual([[DIGEST, context]])
  })

  it('asks resolve for the owner of the record as it was read, frozen and without members it does not know, with the context', async () => {
    const subject = bench({ found: { ...RECORD, secretNote: 'x' } })
    const context = recordingContext()
    await readWith(subject, { authorization: `Bearer ${TOKEN}` }, context)
    expect([subject.resolves, Object.isFrozen(subject.resolves[0]?.[0])]).toStrictEqual([[[RECORD, context]], true])
  })

  it('takes lookups that return promises', async () => {
    const subject = bench({ found: () => Promise.resolve(RECORD), owner: () => Promise.resolve(OWNER) })
    expect(await readWith(subject, { authorization: `Bearer ${TOKEN}` })).toEqual(expect.objectContaining({ outcome: 'identified' }))
  })

  it('keeps scopes of null, which narrow nothing', async () => {
    const reading = (await readWith(bench({ found: { ...RECORD, scopes: null } }), {
      authorization: `Bearer ${TOKEN}`,
    })) as IdentifiedReading
    expect(reading.principal.credential.scopes).toBeNull()
  })

  for (const [label, token] of [
    ['of 19 characters after the prefix', `hfp_${'a'.repeat(19)}`],
    ['of 201 characters after the prefix', `hfp_${'a'.repeat(201)}`],
    ['with a dot', `hfp_${'a'.repeat(10)}.${'a'.repeat(10)}`],
    ['with a character outside the alphabet', `hfp_${'a'.repeat(19)}+`],
  ] as const) {
    it(`refuses a token ${label} and asks the registry nothing`, async () => {
      const subject = bench()
      expect([await readWith(subject, { authorization: `Bearer ${token}` }), subject.finds]).toEqual([UNKNOWN, []])
    })
  }

  for (const length of [20, 200]) {
    it(`looks a token of ${length} characters after the prefix up`, async () => {
      const subject = bench()
      await readWith(subject, { authorization: `Bearer hfp_${'a'.repeat(length)}` })
      expect(subject.finds).toHaveLength(1)
    })
  }

  it('refuses a token the registry does not hold', async () => {
    expect(await readWith(bench({ found: null }), { authorization: `Bearer ${TOKEN}` })).toEqual(UNKNOWN)
  })

  it('does not ask for the owner of a token the registry does not hold', async () => {
    const subject = bench({ found: null })
    await readWith(subject, { authorization: `Bearer ${TOKEN}` })
    expect(subject.resolves).toEqual([])
  })

  it('refuses a request it would not have claimed', async () => {
    expect(await readWith(bench(), {})).toEqual(UNKNOWN)
  })

  it('carries an Origin header without complaint, since a Bearer token is attached by a script and not by the browser', async () => {
    expect(await readWith(bench(), { authorization: `Bearer ${TOKEN}`, origin: 'https://site.example' })).toEqual(
      expect.objectContaining({ outcome: 'identified' })
    )
  })

  describe('expiry', () => {
    it('accepts a token one millisecond before it expires', async () => {
      const subject = bench({ found: { ...RECORD, expiresAt: handClock().now() + 1 } })
      expect(await readWith(subject, { authorization: `Bearer ${TOKEN}` })).toEqual(expect.objectContaining({ outcome: 'identified' }))
    })

    it('refuses a token at the instant it expires', async () => {
      const subject = bench({ found: { ...RECORD, expiresAt: handClock().now() } })
      expect(await readWith(subject, { authorization: `Bearer ${TOKEN}` })).toEqual({
        outcome: 'refused',
        status: 401,
        code: 'registry-token-expired',
      })
    })

    it('reads the clock it was given', async () => {
      const subject = bench({ found: { ...RECORD, expiresAt: handClock().now() + 60000 } })
      subject.clock.shift(60000)
      expect(await readWith(subject, { authorization: `Bearer ${TOKEN}` })).toEqual(
        expect.objectContaining({ code: 'registry-token-expired' })
      )
    })

    it('never expires a token whose expiry is null', async () => {
      const subject = bench()
      subject.clock.shift(10 * 365 * 86400000)
      expect(await readWith(subject, { authorization: `Bearer ${TOKEN}` })).toEqual(expect.objectContaining({ outcome: 'identified' }))
    })

    it('does not ask for the owner of an expired token', async () => {
      const subject = bench({ found: { ...RECORD, expiresAt: 1 } })
      await readWith(subject, { authorization: `Bearer ${TOKEN}` })
      expect(subject.resolves).toEqual([])
    })
  })

  it('refuses a token whose maker is gone', async () => {
    expect(await readWith(bench({ owner: null }), { authorization: `Bearer ${TOKEN}` })).toEqual({
      outcome: 'refused',
      status: 401,
      code: 'registry-token-owner-gone',
    })
  })

  it('starts each of its three refusal codes with registry-token-', async () => {
    const readings = [
      await readWith(bench({ found: null }), { authorization: `Bearer ${TOKEN}` }),
      await readWith(bench({ found: { ...RECORD, expiresAt: 1 } }), { authorization: `Bearer ${TOKEN}` }),
      await readWith(bench({ owner: null }), { authorization: `Bearer ${TOKEN}` }),
    ]
    expect(readings.map((reading) => (reading as { code: string }).code.startsWith('registry-token-'))).toEqual([true, true, true])
  })
})

describe('registryToken, the lookups of the registry', () => {
  const HEADERS = { authorization: `Bearer ${TOKEN}` }

  for (const lookup of ['found', 'owner'] as const) {
    it(`turns a throw of the ${lookup} lookup into 503 identity-unavailable`, async () => {
      const subject = bench({
        [lookup]: () => {
          throw new Error('database down')
        },
      })
      expect(await readWith(subject, HEADERS)).toEqual(UNAVAILABLE)
    })

    it(`reports a rejection of the ${lookup} lookup once, under registry-lookup-failed, with what it rejected with`, async () => {
      const fault = new Error('database down')
      const context = recordingContext()
      await readWith(bench({ [lookup]: () => Promise.reject(fault) }), HEADERS, context)
      expect(context.reports).toEqual([['registry-lookup-failed', fault]])
    })

    it(`lets an HttpError of the ${lookup} lookup through unchanged and unreported`, async () => {
      const failure = httpError(429, 'registry-busy')
      const context = recordingContext()
      const subject = bench({ [lookup]: () => Promise.reject(failure) })
      const thrown = await Promise.resolve(subject.authenticator.read(carrying(HEADERS), context)).catch((error: unknown) => error)
      expect([thrown, context.reports]).toEqual([failure, []])
    })

    it(`rejects with 500 lookup-invalid when the ${lookup} lookup returns nothing`, async () => {
      expect(await readWith(bench({ [lookup]: undefined }), HEADERS)).toEqual(INVALID)
    })
  }

  for (const [label, found] of [
    ['without an id', { ...RECORD, id: undefined }],
    ['with an id of 129 characters', { ...RECORD, id: 'i'.repeat(129) }],
    ['with an id that holds a space', { ...RECORD, id: 'pat 7' }],
    ['with an issuer that is no string', { ...RECORD, issuer: 7 }],
    ['with a subject of 256 characters', { ...RECORD, subject: 's'.repeat(256) }],
    ['with scopes left out', { ...RECORD, scopes: undefined }],
    ['with a scope that holds a space', { ...RECORD, scopes: ['repo read'] }],
    ['with an expiry left out', { ...RECORD, expiresAt: undefined }],
    ['with an expiry that is a string', { ...RECORD, expiresAt: '2030-01-01' }],
    ['with an expiry that is not finite', { ...RECORD, expiresAt: Infinity }],
    ['that is a string', 'pat-7'],
    ['that is true', true],
    [
      'whose member throws while it is read',
      {
        ...RECORD,
        get subject(): string {
          throw new Error('marker-value-given')
        },
      },
    ],
  ] as const) {
    it(`rejects with 500 lookup-invalid for a record ${label}`, async () => {
      expect(await readWith(bench({ found }), HEADERS)).toEqual(INVALID)
    })
  }

  for (const [label, owner] of [
    ['without a tenant', { roles: [] }],
    ['with a tenant that holds a space', { tenant: 'the tenant', roles: [] }],
    ['with roles that are no array', { tenant: 'acme', roles: 'developer' }],
    ['with a role that holds a space', { tenant: 'acme', roles: ['Domain Users'] }],
    ['that is a string', 'acme'],
    [
      'whose member throws while it is read',
      {
        roles: [],
        get tenant(): string {
          throw new Error('marker-value-given')
        },
      },
    ],
  ] as const) {
    it(`rejects with 500 lookup-invalid for an owner ${label}`, async () => {
      expect(await readWith(bench({ owner }), HEADERS)).toEqual(INVALID)
    })
  }

  it('reports a record of the wrong shape once, as lookup-invalid, with an error that holds nothing of it', async () => {
    const context = recordingContext()
    await readWith(bench({ found: { ...RECORD, subject: 'marker value given' } }), HEADERS, context)
    expect(context.reports.map(([code, error]) => [code, (error as Error).name, String(error).includes('marker')])).toEqual([
      ['lookup-invalid', 'TypeError', false],
    ])
  })

  it('annotates nothing, of a token it accepts or of one it refuses', async () => {
    const context = recordingContext()
    await readWith(bench(), HEADERS, context)
    await readWith(bench({ found: null }), HEADERS, context)
    expect(context.annotations).toEqual([])
  })
})

describe('registryToken, a token under the scheme Basic', () => {
  // how: three tildes encode to a group that ends in the 63rd character, which the two alphabets write differently, and the whole needs no padding
  const URL_ALPHABET = `Basic ${Buffer.from(`~~~:${TOKEN}`).toString('base64url')}`
  // how: 49 bytes end in a group of two characters and two pads, whose second character carries four bits no byte takes; setting one keeps the bytes
  const RESPELLED = basic(`x:${TOKEN}`).replace(
    /.==$/,
    (tail) =>
      `${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(tail[0] as string) + 1]}==`
  )

  it('writes its two respelled credentials so that the platform decoder alone would accept them', () => {
    const decoded = [URL_ALPHABET, RESPELLED].map((header) => Buffer.from(header.slice(6), 'base64').toString())
    expect({ decoded, differ: [URL_ALPHABET !== basic(`~~~:${TOKEN}`), RESPELLED !== basic(`x:${TOKEN}`)] }).toEqual({
      decoded: [`~~~:${TOKEN}`, `x:${TOKEN}`],
      differ: [true, true],
    })
  })

  it('identifies the person who made the token sent as the password, whatever the user name', async () => {
    const subject = bench({ scheme: 'Basic' })
    expect([await readWith(subject, { authorization: basic(`any-user:${TOKEN}`) }), subject.finds.map(([digest]) => digest)]).toEqual([
      expect.objectContaining({ outcome: 'identified' }),
      [DIGEST],
    ])
  })

  it('takes the text after the first colon as the token, so an empty user name is no obstacle', async () => {
    expect(await readWith(bench({ scheme: 'Basic' }), { authorization: basic(`:${TOKEN}`) })).toEqual(
      expect.objectContaining({ outcome: 'identified' })
    )
  })

  it('refuses a request that carries Origin with 403 browser-credential, although its token is sound', async () => {
    const subject = bench({ scheme: 'Basic' })
    expect(await readWith(subject, { authorization: basic(`x:${TOKEN}`), origin: 'https://site.example' })).toEqual({
      outcome: 'refused',
      status: 403,
      code: 'browser-credential',
    })
  })

  it('refuses a request whose Origin is the text null, as a sandboxed page sends it', async () => {
    expect(await readWith(bench({ scheme: 'Basic' }), { authorization: basic(`x:${TOKEN}`), origin: 'null' })).toEqual(
      expect.objectContaining({ status: 403, code: 'browser-credential' })
    )
  })

  it('asks the registry nothing for a request that carries Origin', async () => {
    const subject = bench({ scheme: 'Basic' })
    await readWith(subject, { authorization: basic(`x:${TOKEN}`), origin: 'https://site.example' })
    expect(subject.finds).toEqual([])
  })

  for (const [label, authorization] of [
    ['in the URL alphabet', URL_ALPHABET],
    ['without its padding', basic(`xy:${TOKEN}`).slice(0, -1)],
    ['with a second spelling of its last byte', RESPELLED],
    ['that is not UTF-8', basic(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`:${TOKEN}`)]))],
    ['without a colon', basic(TOKEN)],
    ['with an empty password', basic('x:')],
    ['with a password of another kind', basic('user:correct-horse-battery-staple')],
    ['with the token as user name and no password', basic(`${TOKEN}:`)],
    ['with a token of 19 characters after the prefix', basic(`x:hfp_${'a'.repeat(19)}`)],
    ['that is empty', 'Basic'],
    ['with a space in its credentials', `${basic(`x:${TOKEN}`)} trailing`],
  ] as const) {
    it(`refuses a Basic credential ${label} and asks the registry nothing`, async () => {
      const subject = bench({ scheme: 'Basic' })
      expect([await readWith(subject, { authorization }), subject.finds]).toEqual([UNKNOWN, []])
    })
  }

  it('does not read a Bearer header', async () => {
    expect(await readWith(bench({ scheme: 'Basic' }), { authorization: `Bearer ${TOKEN}` })).toEqual(UNKNOWN)
  })
})
