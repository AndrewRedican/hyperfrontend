/* lint-disable workspace/lib-require-jsdoc-example */
import type { CiHost } from '../../../ci-host'
import type { AttemptRef } from '../../model'
import type { RunStateClient, RunStateClientOptions, RunStateFetch, RunStateWriter } from '../types'
import { btoa } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { runStateClient } from '../client'

/** The service every spec speaks to. */
export const ORIGIN = 'https://runs.example.com'

/** The clock every spec starts at. */
export const START = 1765000000000

/** The attempt the writer writes. */
export const REF: AttemptRef = { host: 'ci', run: '8127', attempt: 1 }

/** What a scripted service answers one request with: a status, a whole answer, or no answer at all. */
export type Scripted = number | 'silence' | ScriptedAnswer

/** A whole answer of a scripted service. */
export interface ScriptedAnswer {
  /** The status. */
  readonly status: number
  /** The body: text as it is, anything else as JSON. */
  readonly body?: unknown
  /** The headers, by lowercase name. */
  readonly headers?: Readonly<Record<string, string>>
}

/** One request the scripted service received. */
export interface Call {
  /** The method. */
  readonly method: string
  /** The address below the origin. */
  readonly path: string
  /** The headers. */
  readonly headers: Readonly<Record<string, string>>
  /** The body, parsed, or undefined for a read. */
  readonly body: unknown
}

/** A scripted service, and what it received. */
export interface ScriptedService {
  /** The `fetch` that speaks to it. */
  readonly fetch: RunStateFetch
  /** Every request, in order. */
  readonly calls: Call[]
}

/**
 * Builds a service that answers from a script: the answers in order, then 200; or what a function answers for each request.
 *
 * @param script - The answers, or a function of the request and its index.
 * @returns The `fetch` and the requests it received.
 */
export function scriptedService(script: readonly Scripted[] | ((call: Call, index: number) => Scripted) = []): ScriptedService {
  const calls: Call[] = []
  const fetch: RunStateFetch = async (address, init) => {
    const call: Call = {
      method: init.method,
      path: address.slice(ORIGIN.length),
      headers: init.headers,
      body: init.body === undefined ? undefined : parse(init.body),
    }
    calls.push(call)
    const answer = typeof script === 'function' ? script(call, calls.length - 1) : (script[calls.length - 1] ?? 200)
    if (answer === 'silence') {
      throw createError('socket hang up')
    }
    const { status, body, headers = {} }: ScriptedAnswer = typeof answer === 'number' ? { status: answer } : answer
    return {
      status,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      text: async () => (body === undefined ? '' : typeof body === 'string' ? body : stringify(body)),
    }
  }
  return { fetch, calls }
}

/**
 * Builds the answer of a refused write.
 *
 * @param status - The HTTP status of the refusal.
 * @param code - The service's code.
 * @returns The answer, with the refusal's body.
 */
export function refusal(status: number, code: string): ScriptedAnswer {
  return { status, body: { schema: 1, code, member: null } }
}

/**
 * Builds a workload token whose payload holds the claims given; its signature is no signature.
 *
 * @param claims - The payload's claims.
 * @returns A JWT of three base64url parts.
 */
export function tokenWith(claims: unknown): string {
  const encode = (value: unknown): string => btoa(stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  return `${encode({ alg: 'ES256' })}.${encode(claims)}.c2lnbmF0dXJl`
}

/**
 * Builds a CI host that issues tokens with the function given, or none.
 *
 * @param workloadToken - How a token is asked for, or null for a host that issues none.
 * @returns A CI host of run 8127, whose other members do nothing.
 */
export function ciHostWith(workloadToken: ((audience: string) => Promise<string>) | null): CiHost {
  return {
    run: {
      id: '8127',
      attempt: 1,
      sequence: 412,
      url: null,
      commit: '4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b',
      ref: null,
      trigger: 'change',
      actor: null,
      change: null,
    },
    log: { group: (heading, body) => [heading, ...body], annotation: null },
    handOff: () => undefined,
    fanOut: () => undefined,
    summary: null,
    startRun: null,
    workloadToken,
    jobs: null,
    credentialVariables: [],
  }
}

/** A clock a spec moves: each wait moves it on by the wait. */
export interface HandClock {
  /** The time. */
  readonly now: () => number
  /** Records a wait and moves the clock on by it. */
  readonly sleep: (ms: number) => Promise<void>
  /** Every wait, in order. */
  readonly waits: number[]
}

/**
 * Builds a clock a spec moves.
 *
 * @param start - Where it starts.
 * @returns The time, the wait and the record of waits.
 */
export function handClock(start = START): HandClock {
  let time = start
  const waits: number[] = []
  return {
    now: () => time,
    sleep: async (ms) => {
      waits.push(ms)
      time += ms
    },
    waits,
  }
}

/** A client against a scripted service, and what a spec reads of it. */
export interface Harness extends ScriptedService {
  /** The client. */
  readonly client: RunStateClient
  /** Its writer. */
  readonly writer: RunStateWriter
  /** The clock. */
  readonly clock: HandClock
  /** Every notice, in order. */
  readonly notices: string[]
  /** The audiences tokens were asked for, in order. */
  readonly asked: string[]
}

/**
 * Builds a writing client against a scripted service, on a CI host that issues a token living an hour unless told otherwise.
 *
 * @param script - What the service answers.
 * @param options - Options of the client to replace.
 * @returns The client, its writer, the requests, the clock, the notices and the audiences asked for.
 */
export function harness(
  script: readonly Scripted[] | ((call: Call, index: number) => Scripted) = [],
  options: Partial<RunStateClientOptions> = {}
): Harness {
  const service = scriptedService(script)
  const clock = handClock()
  const notices: string[] = []
  const asked: string[] = []
  const client = runStateClient(
    {
      service: ORIGIN,
      tenant: 'acme-app',
      host: 'ci',
      audience: 'acme-run-state',
      ciHost: ciHostWith(async (audience) => {
        asked.push(audience)
        return tokenWith({ exp: (clock.now() + 3600000) / 1000 })
      }),
      notice: (message) => notices.push(message),
      ...options,
    },
    { fetch: service.fetch, now: clock.now, sleep: clock.sleep }
  )
  if (client.write === null) {
    throw createError('The harness was given options under which nothing may write.')
  }
  return { ...service, client, writer: client.write, clock, notices, asked }
}
