import type { BaseContext, ServiceRequest, ServiceResponse, Step } from '../service/contract'
import type { Exclusion } from './exclusions'
import type { OffenceReport, Shield } from './shield'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { defineReasons } from './reasons'
import { excludedClients, reportRefusals, tripwire } from './steps'

/** What a spec saw of one request through a step. */
interface Run {
  /** What the step answered, or what it threw. */
  readonly outcome: { readonly answered: ServiceResponse } | { readonly threw: unknown }
  /** Every `annotate` call, in order. */
  readonly annotations: unknown[][]
  /** Every offence reported to the shield. */
  readonly reports: OffenceReport[]
  /** How many times the step called `next`. */
  readonly delegated: number
}

const NEXT: ServiceResponse = Object.freeze({ status: 200, headers: Object.freeze({}), body: null })

/**
 * Builds a request the way the listener does: frozen, with the canonical path given.
 *
 * @param path - The canonical path.
 * @param headers - The request's headers, by lower-case name.
 * @returns The frozen request a step receives.
 */
function requestFor(path: string, headers: Readonly<Record<string, string>> = {}): ServiceRequest {
  return Object.freeze({
    method: 'GET',
    url: path,
    headers: Object.freeze(Object.assign(Object.create(null), headers)),
    path,
    query: Object.freeze({}),
    params: Object.freeze(Object.create(null)),
    body: Object.freeze({ length: null }),
  }) as unknown as ServiceRequest
}

/**
 * Builds a shield stand-in that excludes what a spec says and records what is reported.
 *
 * @param excluded - The exclusion `find` answers for every address, or `null`.
 * @param reports - Where reported offences go.
 * @returns A shield whose lookups and reports the spec controls.
 */
function shieldOf(excluded: Exclusion | null, reports: OffenceReport[]): Shield {
  return {
    service: 'statistics',
    catalog: defineReasons(),
    find: () => excluded,
    report: (offence) => {
      reports.push(offence)
    },
    close: async () => undefined,
  }
}

/**
 * Runs one request through a step.
 *
 * @param build - Builds the step from the shield.
 * @param path - The request's path.
 * @param excluded - What the shield excludes.
 * @param next - What `next` does; answers 200 when omitted.
 * @param headers - The request's headers, by lower-case name.
 * @returns What happened.
 */
async function run(
  build: (shield: Shield) => Step,
  path: string,
  excluded: Exclusion | null = null,
  next: () => Promise<ServiceResponse> = async () => NEXT,
  headers: Readonly<Record<string, string>> = {}
): Promise<Run> {
  const annotations: unknown[][] = []
  const reports: OffenceReport[] = []
  let delegated = 0
  const context: BaseContext = Object.freeze({
    signal: new AbortController().signal,
    client: Object.freeze({ address: '203.0.113.7' }),
    annotate: (...args: unknown[]) => {
      annotations.push(args)
    },
    report: () => undefined,
  })
  const step = build(shieldOf(excluded, reports))
  try {
    const answered = await step(requestFor(path, headers), context, () => {
      delegated += 1
      return next()
    })
    return { outcome: { answered }, annotations, reports, delegated }
  } catch (threw) {
    return { outcome: { threw }, annotations, reports, delegated }
  }
}

const WORDPRESS: Exclusion = Object.freeze({
  range: '203.0.113.7/32',
  since: 0,
  until: null,
  reasons: [{ code: 'scan.wordpress', at: 0, evidence: null, note: null }],
})

describe('excludedClients', () => {
  it('passes a client the shield does not exclude on to the next step', async () => {
    expect((await run(excludedClients, '/v1/downloads')).outcome).toEqual({ answered: NEXT })
  })

  it('answers an excluded client with a bare 403 no cache keeps', async () => {
    expect((await run(excludedClients, '/v1/downloads', WORDPRESS)).outcome).toEqual({
      answered: { status: 403, headers: { 'Cache-Control': 'no-store' }, body: null },
    })
  })

  it('never asks the next step for an excluded client', async () => {
    expect((await run(excludedClients, '/v1/downloads', WORDPRESS)).delegated).toBe(0)
  })

  it('annotates the request with the first reason', async () => {
    expect((await run(excludedClients, '/v1/downloads', WORDPRESS)).annotations).toEqual([['excluded', 'scan.wordpress']])
  })

  it('annotates an exclusion without a reason as unknown', async () => {
    expect((await run(excludedClients, '/', { ...WORDPRESS, reasons: [] })).annotations).toEqual([['excluded', 'unknown']])
  })
})

describe('tripwire', () => {
  it('passes a path no signature matches on to the next step', async () => {
    expect((await run(tripwire, '/v1/unknown')).outcome).toEqual({ answered: NEXT })
  })

  it('answers a scanner path with the 404 of an unknown path', async () => {
    expect((await run(tripwire, '/wp-login.php')).outcome).toEqual({ threw: httpError(404, 'not-found') })
  })

  it('reports a scanner path to the shield', async () => {
    expect((await run(tripwire, '/.git/config')).reports).toEqual([
      { address: '203.0.113.7', code: 'scan.vcs', method: 'GET', path: '/.git/config' },
    ])
  })

  it('annotates a scanner path with its code', async () => {
    expect((await run(tripwire, '/@fs/proc/self/environ')).annotations).toEqual([['tripwire', 'scan.dev-server']])
  })

  it('matches the signatures it is given in place of the kernel ones', async () => {
    const own = (shield: Shield): Step =>
      tripwire(shield, { signatures: [{ code: 'scan.forge-probe', matches: (segments) => segments[0] === 'info' }] })
    expect((await run(own, '/info/refs')).reports.map((report) => report.code)).toEqual(['scan.forge-probe'])
  })

  it('answers a scanner path that a page of another site made a browser ask for, without reporting it', async () => {
    const ran = await run(tripwire, '/wp-login.php', null, async () => NEXT, { 'sec-fetch-site': 'cross-site' })
    expect({ outcome: ran.outcome, reports: ran.reports }).toEqual({ outcome: { threw: httpError(404, 'not-found') }, reports: [] })
  })

  it('annotates a cross-site scanner path as not reported', async () => {
    const ran = await run(tripwire, '/wp-login.php', null, async () => NEXT, { 'sec-fetch-site': 'cross-site' })
    expect(ran.annotations).toEqual([
      ['tripwire', 'scan.wordpress'],
      ['tripwire-reported', 'no'],
    ])
  })

  it('never reports a scanner path a page of a sibling subdomain made a browser ask for', async () => {
    expect((await run(tripwire, '/wp-login.php', null, async () => NEXT, { 'sec-fetch-site': 'same-site' })).reports).toEqual([])
  })

  it('reports a scanner path a browser asked for from the same origin or by a typed address', async () => {
    const ran = await Promise.all(
      ['same-origin', 'none'].map((site) => run(tripwire, '/wp-login.php', null, async () => NEXT, { 'sec-fetch-site': site }))
    )
    expect(ran.map((each) => each.reports.length)).toEqual([1, 1])
  })

  it('leaves the kernel signatures out when it is given its own', async () => {
    const own = (shield: Shield): Step => tripwire(shield, { signatures: [] })
    expect((await run(own, '/wp-login.php')).outcome).toEqual({ answered: NEXT })
  })
})

/**
 * Builds a limit that refuses with 429 when asked to, and otherwise delegates.
 *
 * @param refuses - Whether it refuses.
 * @returns The step builder.
 */
function limitThat(refuses: boolean): (shield: Shield) => Step {
  const limit: Step = (_request, _context, next) => {
    if (refuses) {
      throw httpError(429, 'rate-limited', { 'Retry-After': '1' })
    }
    return next()
  }
  return (shield) => reportRefusals(shield, limit)
}

describe('reportRefusals', () => {
  it('passes the answer of a request the limit lets through', async () => {
    expect((await run(limitThat(false), '/v1/downloads')).outcome).toEqual({ answered: NEXT })
  })

  it('passes the refusal of the limit on unchanged', async () => {
    expect((await run(limitThat(true), '/v1/downloads')).outcome).toEqual({ threw: httpError(429, 'rate-limited', { 'Retry-After': '1' }) })
  })

  it('reports a refusal of the limit as rate.exceeded', async () => {
    expect((await run(limitThat(true), '/v1/downloads')).reports).toEqual([
      { address: '203.0.113.7', code: 'rate.exceeded', method: 'GET', path: '/v1/downloads' },
    ])
  })

  it('never reports a 429 from a step after the limit', async () => {
    const later = async (): Promise<ServiceResponse> => {
      throw httpError(429, 'rate-limited')
    }
    expect((await run(limitThat(false), '/v1/writes', null, later)).reports).toEqual([])
  })

  it('passes a failure from a step after the limit on unchanged', async () => {
    const failure = httpError(503, 'store-unavailable')
    const later = async (): Promise<ServiceResponse> => {
      throw failure
    }
    expect((await run(limitThat(false), '/v1/writes', null, later)).outcome).toEqual({ threw: failure })
  })

  it('never reports a failure of the limit that is no 429', async () => {
    const failing: Step = () => {
      throw httpError(503, 'store-unavailable')
    }
    expect((await run((shield) => reportRefusals(shield, failing), '/v1/downloads')).reports).toEqual([])
  })

  it('never reports a thrown value that is no HTTP error', async () => {
    const failing: Step = () => {
      throw new Error('broken')
    }
    expect((await run((shield) => reportRefusals(shield, failing), '/v1/downloads')).reports).toEqual([])
  })
})
