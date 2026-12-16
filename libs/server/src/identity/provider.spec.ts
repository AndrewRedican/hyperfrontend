import type { IdentityProviderOptions } from './provider'
import { randomBytes } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { CLIENT_ID, failureOf, ISSUER, providerBench, REDIRECT_URI } from './__test-utils__/provider-bench'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { scriptedFetch } from './__test-utils__/scripted-fetch'
import { pkceChallenge } from './flow'
import { createIdentityProvider } from './provider'
import { openFlow } from './sealed'

const NO_ISSUER =
  '"issuer" must be an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it.'
const NO_CLIENT = '"clientId" must be 1 to 255 visible ASCII characters.'
const NO_SECRET = '"clientSecret" must be a secret of 1 to 1024 characters.'
const NO_REDIRECT = '"redirectUri" must be an https URL, or http on a loopback host, without credentials, query or fragment.'
const NO_SCOPES = '"scopes" must be an array of 1 to 16 scopes of 1 to 128 visible ASCII characters, "openid" among them.'
const NO_KEYS = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'
const NO_ALGORITHMS = '"algorithms" must be a non-empty array of "RS256" and "ES256", each listed once.'
const NO_COOKIE_NAME = '"cookieName" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'
const NO_PREFIX = '"storePrefix" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'
const NO_CLOCK = '"clock.now()" must be Unix time in milliseconds.'
const NO_INSECURE = '"insecure" must be false or omitted unless "redirectUri" is http on a loopback host.'
const LOOPBACK_REDIRECT = 'http://localhost:8080/auth/callback'
const MARKER = 'marker-value-that-must-not-be-echoed'

/**
 * Builds the options of a sound relying party.
 *
 * @param overrides - Members that replace the sound ones; a member overridden with `undefined` reads as left out.
 * @returns The options.
 */
const sound = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  issuer: ISSUER,
  clientId: CLIENT_ID,
  redirectUri: REDIRECT_URI,
  keys: ringOf('k1'),
  ...overrides,
})

/**
 * Builds a list of scopes with a hole in it.
 *
 * @returns `openid`, nothing, `email`.
 */
const holed = (): string[] => {
  const scopes = ['openid']
  scopes[2] = 'email'
  return scopes
}

/**
 * Stands in for a function that fails when it is called.
 *
 * @throws {Error} Always.
 */
const failing = (): never => {
  throw new Error('not readable')
}

/**
 * Builds a relying party from options no compiler has seen, on a hand clock and a provider that is never called, and gives back the lines of the error it threw.
 *
 * @param options - The options as a caller without types would write them.
 * @param clock - The clock handed in.
 * @returns The problem lines, without their indent, or `null` when the relying party was built.
 */
const problems = (options: unknown, clock: unknown = handClock()): string[] | null => {
  try {
    createIdentityProvider(options as IdentityProviderOptions, { clock: clock as never, http: scriptedFetch().http })
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

describe('createIdentityProvider, its options', () => {
  it('builds a relying party from the four required options', () => {
    expect(problems(sound())).toBeNull()
  })

  it('builds a frozen relying party that shows its issuer', () => {
    const provider = createIdentityProvider(sound() as unknown as IdentityProviderOptions)
    expect([Object.isFrozen(provider), provider.issuer, Object.keys(provider)]).toEqual([true, ISSUER, ['issuer', 'begin', 'complete']])
  })

  it('fetches nothing when it is built', () => {
    expect(providerBench().fetch.calls).toEqual([])
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      createIdentityProvider(undefined as unknown as IdentityProviderOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid createIdentityProvider options:\n  - "options" must be an object.',
    })
  })

  it.each([
    ['left out', undefined],
    ['with an upper-case host', 'https://IDP.example'],
    ['with a default port', 'https://idp.example:443'],
    ['with a query', 'https://idp.example?tenant=a'],
    ['with a fragment', 'https://idp.example#a'],
    ['with credentials', 'https://user:pass@idp.example'],
    ['of plain http on a public host', 'http://idp.example'],
    ['without a scheme', 'accounts.google.com'],
    ['of 256 characters', `https://idp.example/${'a'.repeat(236)}`],
  ])('refuses an issuer %s', (_label, issuer) => {
    expect(problems(sound({ issuer }))).toEqual([NO_ISSUER])
  })

  it.each([['https://accounts.google.com'], ['https://tenant.example/'], ['http://127.0.0.1:9000'], ['http://localhost:9000/realm']])(
    'accepts the issuer %s',
    (issuer) => {
      expect(problems(sound({ issuer }))).toBeNull()
    }
  )

  it.each([
    ['left out', undefined],
    ['empty', ''],
    ['with a space', 'my client'],
    ['of 256 characters', 'c'.repeat(256)],
    ['that is a number', 7],
  ])('refuses a client id %s', (_label, clientId) => {
    expect(problems(sound({ clientId }))).toEqual([NO_CLIENT])
  })

  it.each([
    ['of 1025 characters', { reveal: () => 's'.repeat(1025) }],
    ['that reveals an empty text', { reveal: () => '' }],
    ['that reveals no text', { reveal: () => 7 }],
    ['that throws when it is revealed', { reveal: failing }],
    ['that is a bare text', 'a-secret-in-the-wrong-place'],
    ['that is null', null],
  ])('refuses a client secret %s', (_label, clientSecret) => {
    expect(problems(sound({ clientSecret }))).toEqual([NO_SECRET])
  })

  it.each([
    ['of one character', 's'],
    ['of 1024 characters', 's'.repeat(1024)],
    ['with a space and a character outside ASCII', 'pass phrase é'],
  ])('accepts a client secret %s', (_label, text) => {
    expect(problems(sound({ clientSecret: { reveal: () => text } }))).toBeNull()
  })

  it.each([
    ['left out', undefined],
    ['with a query', 'https://app.example/auth/callback?next=a'],
    ['with an empty query', 'https://app.example/auth/callback?'],
    ['with a fragment', 'https://app.example/auth/callback#a'],
    ['with credentials', 'https://user:pass@app.example/auth/callback'],
    ['of plain http on a public host', 'http://app.example/auth/callback'],
    ['that is a path', '/auth/callback'],
    ['that is a number', 7],
  ])('refuses a redirect address %s', (_label, redirectUri) => {
    expect(problems(sound({ redirectUri }))).toEqual([NO_REDIRECT])
  })

  it('accepts a redirect address of plain http on a loopback host', () => {
    expect(problems(sound({ redirectUri: 'http://127.0.0.1:8080/auth/callback' }))).toBeNull()
  })

  it.each([
    ['that are no list', 'openid'],
    ['that are empty', []],
    ['without openid', ['email', 'profile']],
    ['of 17 entries', ['openid', ...Array.from({ length: 16 }, (_, index) => `scope-${index}`)]],
    ['with a scope that holds a space', ['openid', 'two words']],
    ['with a scope of 129 characters', ['openid', 's'.repeat(129)]],
    ['with a scope that is no text', ['openid', 7]],
    ['with a hole', holed()],
  ])('refuses scopes %s', (_label, scopes) => {
    expect(problems(sound({ scopes }))).toEqual([NO_SCOPES])
  })

  it('accepts sixteen scopes with openid among them', () => {
    expect(problems(sound({ scopes: [...Array.from({ length: 15 }, (_, index) => `scope-${index}`), 'openid'] }))).toBeNull()
  })

  it.each([
    ['left out', undefined],
    ['that is the text of one', 'k1:c2VjcmV0'],
    ['that is an empty object', {}],
  ])('refuses a key ring %s', (_label, keys) => {
    expect(problems(sound({ keys }))).toEqual([NO_KEYS])
  })

  it.each([
    ['that are no list', 'RS256'],
    ['that are empty', []],
    ['with an algorithm the tier does not verify', ['RS256', 'HS256']],
    ['with none', ['none']],
    ['with one listed twice', ['ES256', 'ES256']],
    ['with a hole', Object.assign(new Array(2), { 1: 'ES256' })],
  ])('refuses algorithms %s', (_label, algorithms) => {
    expect(problems(sound({ algorithms }))).toEqual([NO_ALGORITHMS])
  })

  for (const algorithms of [['RS256'], ['ES256'], ['ES256', 'RS256']]) {
    it(`accepts the algorithms ${algorithms.join(' and ')}`, () => {
      expect(problems(sound({ algorithms }))).toBeNull()
    })
  }

  it.each([
    ['cookieName', 'Sign-In', NO_COOKIE_NAME],
    ['cookieName', '__Host-sign-in', NO_COOKIE_NAME],
    ['cookieName', 'a'.repeat(33), NO_COOKIE_NAME],
    ['storePrefix', 'identity:flows', NO_PREFIX],
    ['storePrefix', '', NO_PREFIX],
    ['insecure', 'yes', '"insecure" must be a boolean.'],
    ['insecure', 1, '"insecure" must be a boolean.'],
  ])('refuses the option %s given as %j', (option, value, line) => {
    expect(problems(sound({ [option]: value }))).toEqual([line])
  })

  it.each([['http://localhost:8080/auth/callback'], ['http://127.0.0.1:8080/auth/callback'], ['http://[::1]:8080/auth/callback']])(
    'accepts insecure beside the redirect address %s',
    (redirectUri) => {
      expect(problems(sound({ insecure: true, redirectUri }))).toBeNull()
    }
  )

  it.each([['https://app.example/auth/callback'], ['https://localhost:8443/auth/callback']])(
    'refuses insecure beside the redirect address %s, which a browser reaches over TLS',
    (redirectUri) => {
      expect(problems(sound({ insecure: true, redirectUri }))).toEqual([NO_INSECURE])
    }
  )

  it.each([[false], [undefined]])('accepts insecure given as %j beside an https redirect address', (insecure) => {
    expect(problems(sound({ insecure }))).toBeNull()
  })

  it('says one line, about the redirect address, for insecure beside a redirect address that is refused', () => {
    expect(problems(sound({ insecure: true, redirectUri: 'http://app.example/auth/callback' }))).toEqual([NO_REDIRECT])
  })

  it.each([
    ['flowLifetimeMs', 59999, 60000, 3600000],
    ['flowLifetimeMs', 3600001, 60000, 3600000],
    ['flowLifetimeMs', 60000.5, 60000, 3600000],
    ['clockSkewMs', -1, 0, 300000],
    ['clockSkewMs', 300001, 0, 300000],
    ['exchangeTimeoutMs', 99, 100, 30000],
    ['exchangeTimeoutMs', 30001, 100, 30000],
    ['exchangeTimeoutMs', '10000', 100, 30000],
  ])('refuses %s of %j', (option, value, lowest, highest) => {
    expect(problems(sound({ [option]: value }))).toEqual([`"${option}" must be an integer between ${lowest} and ${highest}.`])
  })

  it.each([
    ['flowLifetimeMs', 60000],
    ['flowLifetimeMs', 3600000],
    ['clockSkewMs', 0],
    ['clockSkewMs', 300000],
    ['exchangeTimeoutMs', 100],
    ['exchangeTimeoutMs', 30000],
  ])('accepts %s of %j', (option, value) => {
    expect(problems(sound({ [option]: value }))).toBeNull()
  })

  it('refuses cache numbers by the rules of a remote document', () => {
    expect(problems(sound({ documents: { cooldownMs: 60000, refreshMs: 30000 } }))).toEqual([
      '"documents.refreshMs" must be an integer between "documents.cooldownMs" and 86400000.',
    ])
  })

  it('refuses cache numbers that are no object', () => {
    expect(problems(sound({ documents: 5000 }))).toEqual(['"documents" must be an object.'])
  })

  it('refuses an option it does not know, such as the client secret under a mistyped name', () => {
    expect(problems(sound({ clientsecret: { reveal: () => 'marker-value-given' } }))).toEqual(['"clientsecret" is not an option.'])
  })

  it('refuses a cache number under a mistyped name', () => {
    expect(problems(sound({ documents: { coolDownMs: 1000 } }))).toEqual(['"documents.coolDownMs" is not an option.'])
  })

  it('takes a cache number set to undefined as left out', () => {
    expect(problems(sound({ documents: { cooldownMs: undefined, maxBytes: undefined } }))).toBeNull()
  })

  it('names each function a store lacks', () => {
    expect(problems(sound({ store: { get: async () => null } }))).toEqual([
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
    ])
  })

  it('names all three functions for a store that is no object', () => {
    expect(problems(sound({ store: 'redis://cache' }))).toEqual([
      '"store.get" must be a function.',
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
    ])
  })

  it.each([
    ['whose reading starts at zero', { now: () => 5000, setTimeout, clearTimeout }],
    ['that throws', { now: failing }],
    ['that is no clock', {}],
  ])('refuses a clock %s', (_label, clock) => {
    expect(problems(sound(), clock)).toEqual([NO_CLOCK])
  })

  it('lists every problem in the order the options are documented', () => {
    expect(
      problems(
        {
          issuer: 'idp',
          clientId: '',
          clientSecret: {},
          redirectUri: 'callback',
          scopes: [],
          keys: null,
          algorithms: [],
          cookieName: 'A',
          flowLifetimeMs: 1,
          clockSkewMs: -1,
          exchangeTimeoutMs: 1,
          insecure: 0,
          documents: { timeoutMs: 1 },
          store: {},
          storePrefix: 'B',
        },
        {}
      )
    ).toEqual([
      NO_ISSUER,
      NO_CLIENT,
      NO_SECRET,
      NO_REDIRECT,
      NO_SCOPES,
      NO_KEYS,
      NO_ALGORITHMS,
      NO_COOKIE_NAME,
      '"flowLifetimeMs" must be an integer between 60000 and 3600000.',
      '"clockSkewMs" must be an integer between 0 and 300000.',
      '"exchangeTimeoutMs" must be an integer between 100 and 30000.',
      '"insecure" must be a boolean.',
      '"documents.timeoutMs" must be an integer between 100 and 30000.',
      '"store.get" must be a function.',
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
      NO_PREFIX,
      NO_CLOCK,
    ])
  })

  it('echoes no value it was given', () => {
    const given = { issuer: MARKER, clientId: `${MARKER} `, clientSecret: { reveal: () => MARKER.repeat(60) }, redirectUri: MARKER }
    const message = (
      problems({ ...given, scopes: [MARKER], cookieName: MARKER.toUpperCase(), storePrefix: `${MARKER}!` }) as string[]
    ).join('\n')
    expect(message.toLowerCase()).not.toContain(MARKER)
  })
})

describe('begin', () => {
  it('sets the flow cookie under its prefixed name with the attributes of a flow', async () => {
    const { line } = await providerBench().begin()
    expect(line).toMatch(/^__Host-sign-in=[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/)
  })

  it('returns one frozen line', async () => {
    const begun = await providerBench().provider.begin({}, recordingContext())
    expect([Object.isFrozen(begun), Object.isFrozen(begun.cookies), begun.cookies.length]).toEqual([true, true, 1])
  })

  it('drops the prefix and Secure for plain http in development', async () => {
    const { line } = await providerBench({ provider: { insecure: true, redirectUri: LOOPBACK_REDIRECT } }).begin()
    expect(line).toMatch(/^sign-in=[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax$/)
  })

  it('names the cookie as it was told', async () => {
    const { line } = await providerBench({ provider: { cookieName: 'sign-in-b' } }).begin()
    expect(line.split('=', 1)).toEqual(['__Host-sign-in-b'])
  })

  it('rounds the Max-Age of a lifetime that is not whole seconds up', async () => {
    const { line } = await providerBench({ provider: { flowLifetimeMs: 60500 } }).begin()
    expect(line).toContain('; Max-Age=61;')
  })

  it('sends the browser to the authorization endpoint with the parameters of the code flow in order', async () => {
    const { url } = await providerBench().begin()
    expect([`${url.origin}${url.pathname}`, [...url.searchParams.keys()]]).toEqual([
      'https://idp.example/authorize',
      ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'nonce', 'code_challenge', 'code_challenge_method'],
    ])
  })

  it('asks for a code with S256, for the client and the redirect address it was built with, and for openid alone', async () => {
    const { url } = await providerBench().begin()
    const sent = Object.fromEntries(url.searchParams)
    expect({ ...sent, state: '', nonce: '', code_challenge: '' }).toEqual({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: 'openid',
      state: '',
      nonce: '',
      code_challenge: '',
      code_challenge_method: 'S256',
    })
  })

  it('asks for the scopes it was built with', async () => {
    const { url } = await providerBench({ provider: { scopes: ['openid', 'email', 'groups'] } }).begin()
    expect(url.searchParams.get('scope')).toBe('openid email groups')
  })

  it('keeps a query the authorization endpoint already has', async () => {
    const { url } = await providerBench({ discovery: { authorization_endpoint: 'https://idp.example/authorize?tenant=a' } }).begin()
    expect(url.href.startsWith('https://idp.example/authorize?tenant=a&response_type=code&')).toBe(true)
  })

  it('seals the state, the nonce and the verifier whose challenge it sent, for this provider and client', async () => {
    const bench = providerBench()
    const { url, cookie } = await bench.begin('/reports')
    const opened = await openFlow({ keys: ringOf('k1'), cookieName: '__Host-sign-in', randomBytes }, cookie.split('=')[1] as string)
    const flow = opened.ok === true ? opened.payload : null
    expect({ ...flow, verifier: flow === null ? '' : pkceChallenge(flow.verifier), id: flow?.id.length }).toEqual({
      id: 22,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      state: url.searchParams.get('state'),
      nonce: url.searchParams.get('nonce'),
      verifier: url.searchParams.get('code_challenge'),
      returnTo: '/reports',
      expiresAt: bench.clock.now() + 600000,
    })
  })

  it('seals a whole number of milliseconds as the expiry, whatever the clock reads', async () => {
    const bench = providerBench()
    bench.clock.shift(0.75)
    const { cookie } = await bench.begin()
    const opened = await openFlow({ keys: ringOf('k1'), cookieName: '__Host-sign-in', randomBytes }, cookie.split('=')[1] as string)
    expect(opened.ok === true ? opened.payload.expiresAt : null).toBe(1700000600000)
  })

  it('draws the values of the flow and of its seal from the injected source', async () => {
    const asked: number[] = []
    const provider = createIdentityProvider(sound() as unknown as IdentityProviderOptions, {
      clock: handClock(),
      http: providerBench().fetch.http,
      randomBytes: (length) => {
        asked.push(length)
        return Buffer.alloc(length, asked.length)
      },
    })
    await provider.begin({}, recordingContext())
    expect(asked).toEqual([16, 16, 16, 32, 16, 12])
  })

  it('makes a new state, nonce and challenge for every sign-in', async () => {
    const bench = providerBench()
    const [first, second] = [await bench.begin(), await bench.begin()]
    const values = [first, second].flatMap(({ url }) => ['state', 'nonce', 'code_challenge'].map((name) => url.searchParams.get(name)))
    expect(new Set(values).size).toBe(6)
  })

  it('fetches the discovery document on first use and not again', async () => {
    const bench = providerBench()
    await bench.begin()
    await bench.begin()
    expect(bench.fetch.calls.map((call) => call.url)).toEqual(['https://idp.example/.well-known/openid-configuration'])
  })

  it('rejects 503 when the provider is down, and sets nothing', async () => {
    const bench = providerBench()
    bench.fetch.queue(new Error('down'))
    expect(await failureOf(bench.provider.begin({}, recordingContext()))).toEqual({
      status: 503,
      code: 'identity-unavailable',
      cookie: null,
    })
  })

  it('reports a provider that is down as discovery-failed', async () => {
    const bench = providerBench()
    bench.fetch.queue(new Error('down'))
    const context = recordingContext()
    await failureOf(bench.provider.begin({}, context))
    expect(context.reports.map(([code]) => code)).toEqual(['discovery-failed'])
  })

  it('rejects 503 when the provider signs under none of the algorithms it was told', async () => {
    const bench = providerBench({
      provider: { algorithms: ['ES256'] },
      discovery: { id_token_signing_alg_values_supported: ['RS256'] },
    })
    expect(await failureOf(bench.provider.begin({}, recordingContext()))).toEqual({
      status: 503,
      code: 'identity-unavailable',
      cookie: null,
    })
  })

  it('rejects 503 when the document names a loopback token endpoint for a public issuer', async () => {
    const bench = providerBench({ discovery: { token_endpoint: 'http://127.0.0.1:2375/containers/create' } })
    expect(await failureOf(bench.provider.begin({}, recordingContext()))).toEqual({
      status: 503,
      code: 'identity-unavailable',
      cookie: null,
    })
  })
})

describe('begin, the place to return to', () => {
  /**
   * Begins and completes a sign-in and reads where the browser would be sent.
   *
   * @param returnTo - What the sign-in was begun with.
   * @returns The path the completed sign-in names.
   */
  const returned = async (returnTo: unknown): Promise<string> => {
    const bench = providerBench()
    const begun = await bench.begin(returnTo as string)
    return (await bench.provider.complete(bench.answer(begun), recordingContext())).returnTo
  }

  it.each([['/reports'], ['/reports?page=2&q=a%20b'], ['/'], [`/${'a'.repeat(1023)}`]])('seals the same-origin path %s', async (path) => {
    expect(await returned(path)).toBe(path)
  })

  it('returns to the root when nothing was asked for', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    expect((await bench.provider.complete(bench.answer(begun), recordingContext())).returnTo).toBe('/')
  })

  it.each([
    ['a protocol-relative address', '//evil.example'],
    ['a slash and a backslash', '/\\evil.example'],
    ['a scheme', 'https://evil.example/'],
    ['a backslash further in', '/a\\b'],
    ['a line break', '/a\nb'],
    ['a NUL', '/a\u0000b'],
    ['a space', '/a b'],
    ['1025 characters', `/${'a'.repeat(1024)}`],
    ['a number', 7],
  ])('returns to the root when %s was asked for', async (_label, returnTo) => {
    expect(await returned(returnTo)).toBe('/')
  })
})
