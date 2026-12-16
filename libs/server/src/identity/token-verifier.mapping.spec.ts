import type { HttpError } from '../service/http-error'
import type { HttpAnswer, IdentityContext, VerifiedToken } from './types'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { rsaPair } from './__test-utils__/keys'
import { recordingContext } from './__test-utils__/requests'
import { ISSUER_A, ISSUER_B, JWKS_A, JWKS_B, KEY_A, KEY_B, keysOfA, settled, tokenOf, verifierBench } from './__test-utils__/verifier-bench'

const ES256 = { alg: 'ES256', kid: 'a1' }
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const MAPPED = { subject: 'u-1', tenant: 'acme', roles: ['reader'], scopes: null }

describe('createTokenVerifier, two issuers', () => {
  it('refuses a token of issuer B that claims to be of issuer A under its own key id', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_A }, KEY_B)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-key-unknown')
  })

  it('refuses a token of issuer B that claims to be of issuer A under a key id of issuer A', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, ES256, { iss: ISSUER_A }, KEY_B), recordingContext()))).toBe('token-signature')
  })

  it('looks a token only up in the keys of the issuer it claims', async () => {
    const { verifier, clock, provider } = verifierBench()
    await verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_A }, KEY_B), recordingContext())
    expect(provider.calls.map((call) => call.url)).toEqual([JWKS_A])
  })

  it('refuses a token of issuer A made for the audience of issuer B', async () => {
    const { verifier, clock } = verifierBench()
    expect(await settled(verifier.verify(tokenOf(clock, ES256, { aud: 'reports-b' }, KEY_A), recordingContext()))).toBe('token-audience')
  })

  it('refuses a token of issuer B made for the audience of issuer A', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_B, aud: 'reports' }, KEY_B)
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-audience')
  })

  it('refuses an algorithm issuer B does not accept, although issuer A does', async () => {
    const { verifier, clock } = verifierBench()
    const token = tokenOf(clock, { alg: 'RS256', kid: 'r1' }, { iss: ISSUER_B, aud: 'reports-b' }, rsaPair())
    expect(await settled(verifier.verify(token, recordingContext()))).toBe('token-algorithm')
  })

  it('fetches no key set for an algorithm the issuer does not accept', async () => {
    const { verifier, clock, provider } = verifierBench()
    await verifier.verify(tokenOf(clock, { alg: 'RS256', kid: 'r1' }, { iss: ISSUER_B, aud: 'reports-b' }, rsaPair()), recordingContext())
    expect(provider.calls).toEqual([])
  })

  it('fetches each issuer key set from its own address', async () => {
    const { verifier, clock, provider } = verifierBench()
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    await verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_B, aud: 'reports-b' }, KEY_B), recordingContext())
    expect(provider.calls.map((call) => call.url)).toEqual([JWKS_A, JWKS_B])
  })

  it('fetches the key set of every issuer under the bounds it was told', async () => {
    const { verifier, clock, provider } = verifierBench({ keySets: { timeoutMs: 900, maxBytes: 20000 } })
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    await verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'b1' }, { iss: ISSUER_B, aud: 'reports-b' }, KEY_B), recordingContext())
    expect(provider.calls.map(({ url, timeoutMs, maxBytes }) => ({ url, timeoutMs, maxBytes }))).toEqual([
      { url: JWKS_A, timeoutMs: 900, maxBytes: 20000 },
      { url: JWKS_B, timeoutMs: 900, maxBytes: 20000 },
    ])
  })
})

describe('createTokenVerifier, the mapping', () => {
  it('hands the mapping the deeply frozen claims and the context it was given', async () => {
    const seen: unknown[][] = []
    const { verifier, clock } = verifierBench({
      mapClaims: (claims, context) => {
        seen.push([claims['sub'], Object.isFrozen(claims), Object.isFrozen(claims['groups']), context])
        return MAPPED
      },
    })
    const context = recordingContext()
    await verifier.verify(tokenOf(clock, ES256, { groups: ['admin'] }, KEY_A), context)
    expect(seen).toEqual([['u-1', true, true, context]])
  })

  it('does not call the mapping for a token that failed a check', async () => {
    let calls = 0
    const { verifier, clock } = verifierBench({
      mapClaims: () => {
        calls += 1
        return MAPPED
      },
    })
    await verifier.verify(tokenOf(clock, ES256, { aud: 'billing' }, KEY_A), recordingContext())
    expect(calls).toBe(0)
  })

  it('refuses a token whose caller the mapping does not know', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => null })
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('token-unmapped')
  })

  it('takes a mapping that returns a promise', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => Promise.resolve({ ...MAPPED, scopes: ['reports:read'] }) })
    const verdict = (await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())) as VerifiedToken
    expect(verdict.principal.credential.scopes).toEqual(['reports:read'])
  })

  it('refuses a token whose caller a mapping promise does not know', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => Promise.resolve(null) })
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('token-unmapped')
  })

  for (const [label, returned] of [
    ['an object without a tenant', { subject: 'u-1', roles: [], scopes: null }],
    ['an object without scopes written out', { subject: 'u-1', tenant: 'acme', roles: [] }],
    ['roles that are no array', { ...MAPPED, roles: 'reader' }],
    ['scopes that are no array', { ...MAPPED, scopes: 'reports:read' }],
    ['a subject that is no string', { ...MAPPED, subject: 7 }],
    ['a string', 'u-1'],
    ['nothing', undefined],
    [
      'an object whose member throws while it is read',
      {
        ...MAPPED,
        get tenant(): string {
          throw new Error('marker-value-given')
        },
      },
    ],
  ] as const) {
    it(`rejects with 500 lookup-invalid for a mapping that returns ${label}`, async () => {
      const { verifier, clock } = verifierBench({ mapClaims: () => returned as never })
      expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toEqual({
        status: 500,
        code: 'lookup-invalid',
      })
    })
  }

  it('reports a mapping of the wrong shape once, as lookup-invalid', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => ({ subject: 'u-1' }) as never })
    const context = recordingContext()
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context))
    expect(context.reports.map(([code, error]) => [code, (error as Error).name])).toEqual([['lookup-invalid', 'TypeError']])
  })

  for (const [label, returned] of [
    ['a subject with a space', { ...MAPPED, subject: 'Jo Doe' }],
    ['a role with a space', { ...MAPPED, roles: ['Domain Users'] }],
    ['65 roles', { ...MAPPED, roles: Array.from({ length: 65 }, (_, index) => `role-${index}`) }],
    ['an empty tenant', { ...MAPPED, tenant: '' }],
    ['a scope that is no string', { ...MAPPED, scopes: [7] }],
  ] as const) {
    it(`rejects with 500 principal-invalid for a mapping that returns ${label}`, async () => {
      const { verifier, clock } = verifierBench({ mapClaims: () => returned as never })
      expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toEqual({
        status: 500,
        code: 'principal-invalid',
      })
    })
  }

  it('reports a principal that fails the check once, as principal-invalid, with an error that holds nothing of the caller', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => ({ ...MAPPED, subject: 'marker value given' }) })
    const context = recordingContext()
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context))
    expect(context.reports.map(([code, error]) => [code, (error as Error).name, String(error).includes('marker')])).toEqual([
      ['principal-invalid', 'TypeError', false],
    ])
  })

  it('turns a mapping that throws into 503 identity-unavailable', async () => {
    const { verifier, clock } = verifierBench({
      mapClaims: () => {
        throw new Error('directory down')
      },
    })
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('reports a mapping that throws once, under claim-mapping-failed, with what it threw', async () => {
    const fault = new Error('directory down')
    const { verifier, clock } = verifierBench({ mapClaims: () => Promise.reject(fault) })
    const context = recordingContext()
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context))
    expect(context.reports).toEqual([['claim-mapping-failed', fault]])
  })

  it('lets an HttpError of the mapping through unchanged', async () => {
    const failure = httpError(429, 'directory-busy', { 'Retry-After': '5' })
    const { verifier, clock } = verifierBench({
      mapClaims: () => {
        throw failure
      },
    })
    expect(await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()).catch((error: unknown) => error)).toBe(failure)
  })

  it('does not report an HttpError of the mapping', async () => {
    const { verifier, clock } = verifierBench({ mapClaims: () => Promise.reject(httpError(403, 'not-a-member')) })
    const context = recordingContext()
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context))
    expect(context.reports).toEqual([])
  })
})

describe('createTokenVerifier, an issuer that cannot be reached', () => {
  /**
   * Builds a provider that answers issuer A's key set while it is up.
   *
   * @returns The switch and the answering function.
   */
  const outage = (): { down: boolean; answer: () => HttpAnswer | Promise<HttpAnswer> } => {
    const state = {
      down: false,
      answer: (): HttpAnswer | Promise<HttpAnswer> => (state.down ? Promise.reject(new Error('down')) : keysOfA()),
    }
    return state
  }

  it('rejects with 503 when the key set is down and no keys are held', async () => {
    const provider = outage()
    provider.down = true
    const { verifier, clock } = verifierBench({ answer: provider.answer })
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('reports the failed fetch once, as jwks-fetch-failed', async () => {
    const provider = outage()
    provider.down = true
    const { verifier, clock } = verifierBench({ answer: provider.answer })
    const context = recordingContext()
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context))
    expect(context.reports.map(([code]) => code)).toEqual(['jwks-fetch-failed'])
  })

  it('answers 503 at once within the cooldown of a failed fetch, without another attempt', async () => {
    const provider = outage()
    provider.down = true
    const { verifier, clock, provider: scripted } = verifierBench({ answer: provider.answer })
    await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))
    clock.shift(29999)
    const second = await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))
    expect({ second, calls: scripted.calls.length }).toEqual({ second: UNAVAILABLE, calls: 1 })
  })

  it('gives a verdict from the keys it holds, at once, while the key set is down', async () => {
    const provider = outage()
    const { verifier, clock } = verifierBench({ answer: provider.answer })
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    provider.down = true
    clock.shift(3600000)
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toBe('ok')
  })

  it('does not wait for a slow refresh when it holds keys', async () => {
    const slow = createDeferred<HttpAnswer>()
    let fetches = 0
    const { verifier, clock } = verifierBench({
      answer: () => {
        fetches += 1
        return fetches === 1 ? keysOfA() : slow.promise
      },
    })
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    clock.shift(600000)
    const verdict = await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))
    slow.resolve(keysOfA())
    expect({ verdict, fetches }).toEqual({ verdict: 'ok', fetches: 2 })
  })

  it('stops trusting the keys it holds once they are a day old and the key set is still down', async () => {
    const provider = outage()
    const { verifier, clock } = verifierBench({ answer: provider.answer })
    await verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    provider.down = true
    clock.shift(86400000)
    expect(await settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('rejects with 503 for a request whose signal aborts while it waits for the first key set', async () => {
    const slow = createDeferred<HttpAnswer>()
    const { verifier, clock } = verifierBench({ answer: () => slow.promise })
    const context = recordingContext()
    const pending = settled(verifier.verify(tokenOf(clock, ES256, {}, KEY_A), context as IdentityContext))
    await flushPromises()
    context.abort()
    const verdict = await pending
    slow.resolve(keysOfA())
    expect(verdict).toEqual(UNAVAILABLE)
  })

  it('rejects, and does not throw, when it cannot give a verdict', () => {
    const { verifier, clock } = verifierBench({ answer: () => Promise.reject(new Error('down')) })
    const pending = verifier.verify(tokenOf(clock, ES256, {}, KEY_A), recordingContext())
    pending.catch((error: HttpError) => error)
    expect(pending).toBeInstanceOf(Promise)
  })
})
