import type { Handler, ServiceRequest } from '../service/contract'
import type { MaybeIdentified, Principal, Refuse, RefuseOptions } from './types'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError, isHttpError, renderFailure } from '../service/http-error'
import { guard } from '../service/pipeline'
import { jsonResponse } from '../service/responses'
import { requestFor } from './__test-utils__/requests'
import { drive, wire } from './__test-utils__/steps'
import { optionalIdentity } from './identity-step'
import { challengeHeaders, createRefuse } from './refuse'
import { serviceKey } from './service-key'

/** A release as the artifact host of the examples keeps it. */
interface Release {
  /** The tenant the release belongs to. */
  readonly tenant: string
  /** Whether everybody may read it. */
  readonly visibility: 'public' | 'private'
}

const CALLER: Principal = Object.freeze({
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: Object.freeze(['reader']),
  credential: Object.freeze({ kind: 'bearer', id: 'tok-1', scopes: null, via: null }),
})

const KEY = createHash('sha256').update('refuse-spec').digest('base64url')
const RELEASES: Readonly<Record<string, Release>> = {
  open: { tenant: 'globex', visibility: 'public' },
  secret: { tenant: 'globex', visibility: 'private' },
  own: { tenant: 'acme', visibility: 'private' },
}

/**
 * Calls a refusal and gives back what it threw.
 *
 * @param refuse - The refusal of a step.
 * @param principal - What a handler hands in as the caller, which no compiler need have seen.
 * @param how - What a handler hands in as the options.
 * @returns The status, code and headers of an `HttpError`, or the thrown value itself.
 */
const thrownBy = (refuse: Refuse, principal: unknown, how: unknown): unknown => {
  try {
    return refuse(principal as Principal, how as RefuseOptions)
  } catch (error) {
    return isHttpError(error) ? { status: error.status, code: error.code, headers: error.headers } : error
  }
}

/**
 * Builds the readers of an artifact host: a key or nobody, and a handler that hides what a caller may not see, written the way the documentation shows.
 *
 * @param challenge - The challenge of the step.
 * @returns The handler behind the step.
 */
const host = (challenge: string | null): Handler => {
  const key = { secret: { reveal: () => KEY }, tenant: 'acme', roles: ['reader'], scopes: null }
  const readers = optionalIdentity([serviceKey({ realm: 'artifacts', keys: { ci: key } })], { challenge })
  const read: Handler<MaybeIdentified> = (request, { principal }) => {
    const release = RELEASES[request.path.slice('/releases/'.length)] ?? null
    if (release !== null && release.visibility === 'public') return jsonResponse(200, release)
    if (principal === null) return readers.refuse(principal, { hide: true })
    if (release === null || principal.tenant !== release.tenant) return readers.refuse(principal, { hide: true })
    return jsonResponse(200, release)
  }
  return guard(readers.step, read)
}

/**
 * Asks the host for a release.
 *
 * @param challenge - The challenge of the host's step.
 * @param name - The release asked for.
 * @param headers - The request headers.
 * @returns What the request left behind.
 */
const asked = (challenge: string | null, name: string, headers: Record<string, string> = {}): ReturnType<typeof drive> => {
  const request: ServiceRequest = requestFor('GET', `/releases/${name}`, headers)
  return drive([], request, host(challenge))
}

describe('challengeHeaders', () => {
  it('writes the challenge of a step as WWW-Authenticate', () => {
    expect(challengeHeaders('Bearer realm="reports"')).toEqual({ 'WWW-Authenticate': 'Bearer realm="reports"' })
  })

  it('writes nothing for a step without a challenge', () => {
    expect(challengeHeaders(null)).toEqual({})
  })
})

describe('createRefuse, the six rows', () => {
  it.each([[true], [false]])('answers nobody 401 unauthenticated with the challenge of a step that has one, hide being %s', (hide) => {
    expect(thrownBy(createRefuse('Bearer'), null, { hide })).toEqual({
      status: 401,
      code: 'unauthenticated',
      headers: { 'WWW-Authenticate': 'Bearer' },
    })
  })

  it('answers nobody 404 hidden when the step has no challenge and the thing must stay hidden', () => {
    expect(thrownBy(createRefuse(null), null, { hide: true })).toEqual({ status: 404, code: 'hidden', headers: {} })
  })

  it('answers nobody 401 unauthenticated without WWW-Authenticate when the step has no challenge and nothing is hidden', () => {
    expect(thrownBy(createRefuse(null), null, { hide: false })).toEqual({ status: 401, code: 'unauthenticated', headers: {} })
  })

  it.each([['Bearer'], [null]])('answers somebody 404 hidden when the thing must stay hidden, the challenge being %s', (challenge) => {
    expect(thrownBy(createRefuse(challenge), CALLER, { hide: true })).toEqual({ status: 404, code: 'hidden', headers: {} })
  })

  it.each([['Bearer'], [null]])('answers somebody 403 forbidden without a challenge, the challenge being %s', (challenge) => {
    expect(thrownBy(createRefuse(challenge), CALLER, { hide: false })).toEqual({ status: 403, code: 'forbidden', headers: {} })
  })

  it.each([[undefined], ['u-1'], [7], [true]])('answers 500 identity-step-missing for a caller that is %s', (principal) => {
    expect(thrownBy(createRefuse('Bearer'), principal, { hide: true })).toEqual({
      status: 500,
      code: 'identity-step-missing',
      headers: {},
    })
  })
})

describe('createRefuse, a handler that calls it wrongly', () => {
  it.each([[undefined], [null], [{}], [{ hide: 'yes' }], [{ hide: 1 }]])('throws a TypeError for options that are %s', (how) => {
    expect(thrownBy(createRefuse(null), CALLER, how)).toBeInstanceOf(TypeError)
  })

  it('names the option in the message of the TypeError', () => {
    expect((thrownBy(createRefuse(null), null, {}) as Error).message).toBe('refuse: "hide" must be a boolean.')
  })

  it('reports the missing identity step before the options when both are wrong', () => {
    expect(thrownBy(createRefuse(null), undefined, {})).toEqual({ status: 500, code: 'identity-step-missing', headers: {} })
  })
})

describe('a refusal behind an identity step, written in return position', () => {
  it('serves a public release to a stranger', async () => {
    expect((await asked(null, 'open')).response.status).toBe(200)
  })

  it('serves a private release to a caller of its tenant', async () => {
    expect((await asked(null, 'own', { 'x-api-key': KEY })).response.status).toBe(200)
  })

  it('answers a stranger asking for a private release exactly as it answers one asking for a release that does not exist', async () => {
    expect(wire((await asked(null, 'secret')).response)).toEqual(wire((await asked(null, 'no-such-release')).response))
  })

  it('answers a caller of another tenant exactly as it answers a stranger', async () => {
    expect(wire((await asked(null, 'secret', { 'x-api-key': KEY })).response)).toEqual(wire((await asked(null, 'secret')).response))
  })

  it('renders the hidden answer byte for byte as the kernel renders the 404 of an unknown path', async () => {
    expect(wire((await asked(null, 'secret')).response)).toEqual(wire(renderFailure(httpError(404, 'not-found'))))
  })

  it('logs the hidden answer under its own code', async () => {
    expect((await asked(null, 'secret')).context.annotations).toEqual([['failure', 'hidden']])
  })

  it('sends no WWW-Authenticate with the 401 of a step whose challenge is null', async () => {
    const key = { secret: { reveal: () => KEY }, tenant: 'acme', roles: [], scopes: null }
    const readers = optionalIdentity([serviceKey({ realm: 'artifacts', keys: { ci: key } })], { challenge: null })
    const drafts: Handler<MaybeIdentified> = (_request, { principal }) => readers.refuse(principal, { hide: false })
    const { response } = await drive([], requestFor('GET', '/drafts'), guard(readers.step, drafts))
    expect(wire(response)).toEqual({
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      cookies: [],
      body: 'Unauthorized',
    })
  })

  it('sends the challenge of the step with the 401 of a stranger where the step has one', async () => {
    expect((await asked('Bearer', 'secret')).response.headers['WWW-Authenticate']).toBe('Bearer')
  })
})
