import type { FlowBinding } from './flow'
import type { SealedFlow, Sealer } from './sealed'
import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { queryView } from '../service/request-target'
import { ringOf } from './__test-utils__/rings'
import { authorizationCode, authorizationUrl, newFlow, openFlowCookie, pkceChallenge, returnPath, stateRefusal } from './flow'
import { sealFlow } from './sealed'

const BINDING: FlowBinding = { issuer: 'https://idp.example', clientId: 'reports' }
const NOW = 1700000000000
const EXPIRES = NOW + 600000
const NAME = '__Host-sign-in'
const REQUEST = { clientId: 'reports', redirectUri: 'https://app.example/auth/callback', scopes: ['openid'] }

/**
 * Builds the sealer of a flow cookie.
 *
 * @param cookieName - The cookie's full name.
 * @param labels - The key ids of the ring, current first.
 * @returns What a flow is sealed under and opened with.
 */
const sealerOf = (cookieName = NAME, ...labels: string[]): Sealer => ({
  keys: ringOf(...(labels.length === 0 ? ['k1'] : labels)),
  cookieName,
  randomBytes,
})

/**
 * Begins a flow with real random values.
 *
 * @param binding - The provider and the client it belongs to.
 * @param expiresAt - When it is refused.
 * @returns The flow.
 */
const begun = (binding: FlowBinding = BINDING, expiresAt = EXPIRES): SealedFlow => newFlow(binding, '/reports', expiresAt, randomBytes)

/**
 * Seals a flow and writes the `cookie` header a browser would send it back in.
 *
 * @param flow - The sign-in to seal.
 * @param sealer - What it is sealed under.
 * @param name - The name the cookie is sent under; the sealer's when omitted.
 * @returns The text of the `cookie` header.
 */
const headerOf = async (flow: SealedFlow, sealer: Sealer = sealerOf(), name = sealer.cookieName): Promise<string> =>
  `${name}=${await sealFlow(sealer, flow)}`

describe('returnPath', () => {
  it.each([['/'], ['/reports'], ['/reports?page=2&q=a%20b'], ['/a/b;c=d,e'], ['/it\'s<"quoted">&more'], [`/${'a'.repeat(1023)}`]])(
    'keeps the same-origin path %s',
    (path) => {
      expect(returnPath(path)).toBe(path)
    }
  )

  it.each([
    ['a protocol-relative address', '//evil.example'],
    ['a slash and a backslash', '/\\evil.example'],
    ['a scheme', 'https://evil.example/'],
    ['a scheme without slashes', 'javascript:alert(1)'],
    ['a backslash further in', '/reports\\..\\evil'],
    ['a line break', '/reports\nSet-Cookie: a=b'],
    ['a carriage return', '/reports\rx'],
    ['a tab', '/reports\tx'],
    ['a NUL', '/reports\u0000'],
    ['a DEL', '/reports\u007f'],
    ['a space', '/my reports'],
    ['a character outside ASCII', '/réports'],
    ['a path that does not start with a slash', 'reports'],
    ['1025 characters', `/${'a'.repeat(1024)}`],
    ['an empty text', ''],
    ['nothing', undefined],
    ['null', null],
    ['a number', 7],
    ['a list', ['/reports']],
  ])('turns %s into the root', (_label, value) => {
    expect(returnPath(value)).toBe('/')
  })
})

describe('pkceChallenge', () => {
  it('derives the challenge RFC 7636 gives for its verifier', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
})

describe('newFlow', () => {
  it('draws the id, the state, the nonce and the verifier from the injected source, in that order', () => {
    const asked: number[] = []
    newFlow(BINDING, '/', EXPIRES, (length) => {
      asked.push(length)
      return randomBytes(length)
    })
    expect(asked).toEqual([16, 16, 16, 32])
  })

  it('writes each drawn value as base64url', () => {
    const drawn = [Buffer.alloc(16, 1), Buffer.alloc(16, 2), Buffer.alloc(16, 3), Buffer.alloc(32, 4)]
    const flow = newFlow(BINDING, '/reports', EXPIRES, () => drawn.shift() as Buffer)
    expect(flow).toEqual({
      id: Buffer.alloc(16, 1).toString('base64url'),
      issuer: 'https://idp.example',
      clientId: 'reports',
      state: Buffer.alloc(16, 2).toString('base64url'),
      nonce: Buffer.alloc(16, 3).toString('base64url'),
      verifier: Buffer.alloc(32, 4).toString('base64url'),
      returnTo: '/reports',
      expiresAt: EXPIRES,
    })
  })

  it('makes a verifier of 43 characters and an id, a state and a nonce of 22', () => {
    const { id, state, nonce, verifier } = begun()
    expect([id.length, state.length, nonce.length, verifier.length]).toEqual([22, 22, 22, 43])
  })

  it('makes eight different values for two flows', () => {
    const values = [begun(), begun()].flatMap(({ id, state, nonce, verifier }) => [id, state, nonce, verifier])
    expect(new Set(values).size).toBe(8)
  })

  it('freezes the flow', () => {
    expect(Object.isFrozen(begun())).toBe(true)
  })
})

describe('authorizationUrl', () => {
  it('appends the parameters of the code flow in their fixed order', () => {
    const flow = begun()
    expect(authorizationUrl('https://idp.example/authorize', REQUEST, flow)).toBe(
      'https://idp.example/authorize?response_type=code&client_id=reports&redirect_uri=https%3A%2F%2Fapp.example%2Fauth%2Fcallback' +
        `&scope=openid&state=${flow.state}&nonce=${flow.nonce}&code_challenge=${pkceChallenge(flow.verifier)}&code_challenge_method=S256`
    )
  })

  it('sends the digest of the verifier as the challenge', () => {
    const flow = begun()
    expect(new URL(authorizationUrl('https://idp.example/authorize', REQUEST, flow)).searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(flow.verifier).digest('base64url')
    )
  })

  it('never puts the verifier in the address', () => {
    const flow = begun()
    expect(authorizationUrl('https://idp.example/authorize', REQUEST, flow)).not.toContain(flow.verifier)
  })

  it('keeps a query the endpoint already has', () => {
    expect(authorizationUrl('https://idp.example/authorize?tenant=a%2Fb&flag', REQUEST, begun())).toContain(
      'https://idp.example/authorize?tenant=a%2Fb&flag&response_type=code&client_id=reports&'
    )
  })

  it('joins the scopes with a space', () => {
    const url = authorizationUrl('https://idp.example/authorize', { ...REQUEST, scopes: ['openid', 'email', 'profile'] }, begun())
    expect([url.includes('&scope=openid+email+profile&'), new URL(url).searchParams.get('scope')]).toEqual([true, 'openid email profile'])
  })

  it('encodes a client id that needs it', () => {
    const url = authorizationUrl('https://idp.example/authorize', { ...REQUEST, clientId: 'a&b=c#d' }, begun())
    expect(new URL(url).searchParams.get('client_id')).toBe('a&b=c#d')
  })
})

describe('openFlowCookie', () => {
  it('reads the flow of this provider off its cookie', async () => {
    const flow = begun()
    expect(await openFlowCookie(sealerOf(), `theme=dark; ${await headerOf(flow)}`, BINDING, NOW)).toEqual(flow)
  })

  it('reads a flow until the millisecond before it expires', async () => {
    expect(await openFlowCookie(sealerOf(), await headerOf(begun()), BINDING, EXPIRES - 1)).not.toBeNull()
  })

  it('refuses a flow at the millisecond it expires', async () => {
    expect(await openFlowCookie(sealerOf(), await headerOf(begun()), BINDING, EXPIRES)).toBeNull()
  })

  it('refuses a request without a cookie header', async () => {
    expect(await openFlowCookie(sealerOf(), undefined, BINDING, NOW)).toBeNull()
  })

  it('refuses a request without the flow cookie', async () => {
    expect(await openFlowCookie(sealerOf(), 'theme=dark', BINDING, NOW)).toBeNull()
  })

  it('refuses a request with two flow cookies', async () => {
    const header = await headerOf(begun())
    expect(await openFlowCookie(sealerOf(), `${header}; ${header}`, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow cookie whose value is outside the alphabet of a sealed value', async () => {
    expect(await openFlowCookie(sealerOf(), `${NAME}=not a sealed value`, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow cookie whose value was changed', async () => {
    const header = await headerOf(begun())
    expect(await openFlowCookie(sealerOf(), `${header.slice(0, -1)}${header.endsWith('A') ? 'B' : 'A'}`, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow begun at another issuer', async () => {
    const header = await headerOf(begun({ issuer: 'https://other.example', clientId: 'reports' }))
    expect(await openFlowCookie(sealerOf(), header, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow begun for another client id', async () => {
    const header = await headerOf(begun({ issuer: 'https://idp.example', clientId: 'billing' }))
    expect(await openFlowCookie(sealerOf(), header, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow sealed for a cookie of another name and sent under this one', async () => {
    const header = await headerOf(begun(), sealerOf('__Host-other-sign-in'), NAME)
    expect(await openFlowCookie(sealerOf(), header, BINDING, NOW)).toBeNull()
  })

  it('refuses a flow sealed under a key the ring does not hold', async () => {
    const header = await headerOf(begun(), sealerOf(NAME, 'k9'))
    expect(await openFlowCookie(sealerOf(), header, BINDING, NOW)).toBeNull()
  })

  it('reads a flow sealed under a key that is no longer the first', async () => {
    const header = await headerOf(begun(), sealerOf(NAME, 'k1'))
    expect(await openFlowCookie(sealerOf(NAME, 'k2', 'k1'), header, BINDING, NOW)).not.toBeNull()
  })
})

describe('stateRefusal', () => {
  const flow = begun()

  it('passes an answer that carries the state of the flow', () => {
    expect(stateRefusal(queryView(`code=c&state=${flow.state}&iss=https%3A%2F%2Fidp.example`), flow)).toBeNull()
  })

  it.each([
    ['without a state', 'code=c'],
    ['with an empty state', 'code=c&state='],
    ['with a state of 513 characters', `code=c&state=${'s'.repeat(513)}`],
    ['with two states', `state=${flow.state}&state=${flow.state}`],
    ['with two codes', `state=${flow.state}&code=a&code=b`],
    ['with two errors', `state=${flow.state}&error=access_denied&error=server_error`],
    ['with two issuers', `state=${flow.state}&iss=https%3A%2F%2Fidp.example&iss=https%3A%2F%2Fother.example`],
  ])('calls an answer %s malformed', (_label, query) => {
    expect(stateRefusal(queryView(query), flow)).toBe('sign-in-answer-malformed')
  })

  it.each([
    ['another state of the same shape', begun().state],
    ['a state of 512 characters', 's'.repeat(512)],
    ['the state with a character more', `${flow.state}A`],
    ['the state in another case', flow.state.toLowerCase() === flow.state ? flow.state.toUpperCase() : flow.state.toLowerCase()],
  ])('calls an answer with %s a mismatch', (_label, state) => {
    expect(stateRefusal(queryView(`code=c&state=${state}`), flow)).toBe('sign-in-state-mismatch')
  })
})

describe('authorizationCode', () => {
  it.each([['c'], ['4/0AfJohXn_abc-DEF.ghi~'], ['c'.repeat(2048)]])('reads the code %s', (code) => {
    expect(authorizationCode(queryView(`state=s&code=${code}`))).toBe(code)
  })

  it.each([
    ['no code', 'state=s'],
    ['an empty code', 'state=s&code='],
    ['a code of 2049 characters', `code=${'c'.repeat(2049)}`],
    ['a code with a space', 'code=a+b'],
    ['a code with a line break', 'code=a%0Ab'],
    ['a code outside ASCII', 'code=%C3%A9'],
  ])('reads nothing from an answer with %s', (_label, query) => {
    expect(authorizationCode(queryView(query))).toBeNull()
  })
})
