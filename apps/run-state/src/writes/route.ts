import type { AttemptRef, WriteAnswer, WriteRefusal } from '@hyperfrontend/forge/runs'
import type { Handler, ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { AuditLog, MetadataStore } from '@hyperfrontend/server/store'
import type { Trust, Writer } from '../identity/trust'
import type { Limits } from '../limits'
import type { Refused, WriteCall, WriteOutcome } from './support'
import { isRunStateName } from '@hyperfrontend/forge/runs'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { httpError, jsonResponse } from '@hyperfrontend/server'
import { actor } from '@hyperfrontend/server/identity'
import { retain } from '../state/retention'
import { stateStore } from '../state/store'
import { isRefused, refused } from './support'

/** What every write of the service is made with. */
export interface WriteService {
  /** Where every document is kept. */
  readonly metadata: MetadataStore
  /** Where every write that changed something, every conflict and every refusal of a writer is recorded. */
  readonly audit: AuditLog
  /** Who may write and where. */
  readonly trust: Trust
  /** The counts a write is held to. */
  readonly limits: Limits
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** How many runs of each kind a repository keeps. */
  readonly retainRuns: number
}

/** One kind of write: its rule and what the route needs to know of it. */
export interface WriteKind {
  /** What the write is called in the audit log. */
  readonly action: string
  /** The most bytes its body may weigh. */
  readonly maxBytes: number
  /** Tells, from the body as parsed, whether the write carries an end: such a write is never counted against its run. */
  readonly ends: (body: unknown) => boolean
  /** The rule of the write. */
  readonly rule: (call: WriteCall) => Promise<WriteOutcome>
}

/** The names a write's path, or the query of the graph's, may carry. */
type WriteParams = Readonly<Record<string, string | undefined>>

// note: Every answer to a write is the writer's own and is never kept by a cache.
const UNCACHED = { 'Cache-Control': 'no-store' }

/**
 * Reads the attempt a write names, from its path or, for the graph, from its query, and holds each name to its shape.
 *
 * @param request - The request, routed.
 * @returns The tenant, the attempt and the leg or phase the path names.
 * @throws {HttpError} 400 `name-invalid` for a name that fails its shape.
 */
function namesOf(request: ServiceRequest<WriteParams>): WriteNames {
  const { params, query } = request
  const tenant = params['tenant'] as string
  const host = params['host'] ?? query.get('host') ?? ''
  const run = params['run'] ?? query.get('run') ?? ''
  const attempt = params['attempt'] ?? query.get('attempt') ?? ''
  const part = params['leg'] ?? params['phase'] ?? ''
  const shaped =
    isRunStateName('tenant', tenant) &&
    isRunStateName('host', host) &&
    isRunStateName('run', run) &&
    isRunStateName('attempt', attempt) &&
    (part === '' || isRunStateName('leg', part))
  if (!shaped) {
    throw httpError(400, 'name-invalid')
  }
  return { tenant, ref: { host, run, attempt: parseInt(attempt, 10) }, part }
}

/** What a write's path names. */
interface WriteNames {
  /** The service's name for the repository. */
  readonly tenant: string
  /** The attempt. */
  readonly ref: AttemptRef
  /** The leg or the phase, or empty for a write of neither. */
  readonly part: string
}

/**
 * Tells whether a writer's credential reaches the attempt a path names: the repository and the host of its grant, and the run and the try
 * its credential names where it names them.
 *
 * @param writer - Who is writing.
 * @param names - What the path names.
 * @returns `true` for a path the credential may write.
 */
function reaches(writer: Writer, names: WriteNames): boolean {
  const { place } = writer
  return (
    place.tenant === names.tenant &&
    place.host === names.ref.host &&
    (writer.run === null || writer.run === names.ref.run) &&
    (writer.attempt === null || writer.attempt === names.ref.attempt)
  )
}

/**
 * Builds the handler of one kind of write. It holds the names of the path to their shapes, refuses a path the writer's credential does not
 * reach, reads the body under the kind's size, counts a write that ends nothing against its run, runs the rule, records what happened in the
 * audit log, and answers `{ schema, applied, conflicts }` or a refusal `{ schema, code, member }`.
 *
 * @param service - What every write is made with.
 * @param kind - The rule of the write and what the route needs to know of it.
 * @returns The handler, to stand behind the identity step and the count per credential.
 *
 * @example The route that ends an attempt
 * ```typescript
 * import { RUN_BOUNDS } from '@hyperfrontend/forge/runs'
 * import { chain, guard, route } from '@hyperfrontend/server'
 *
 * const end = writeHandler(service, { action: 'attempt.end', maxBytes: RUN_BOUNDS.endBytes, ends: () => true, rule: endAttempt })
 * route('PUT', '/v1/:tenant/runs/:host/:run/attempts/:attempt/end', guard(chain(callers.step, service.limits.perCredential), end))
 * ```
 */
export function writeHandler(service: WriteService, kind: WriteKind): Handler<Identified, WriteParams> {
  const answer = async (request: ServiceRequest<WriteParams>, context: StepContext<Identified>): Promise<ServiceResponse> => {
    const { principal } = context
    const names = namesOf(request)
    const writer = service.trust.writerOf(principal)
    const record = (result: string, detail: Readonly<Record<string, string | number>>): Promise<unknown> =>
      service.audit.append(principal.tenant, {
        action: kind.action,
        actor: actor(principal),
        target: request.path,
        detail: { result, ...detail },
      })
    const refuse = async (outcome: Refused): Promise<ServiceResponse> => {
      context.annotate('failure', outcome.code)
      if (outcome.status === 403) {
        await record('refused', { code: outcome.code })
      }
      return jsonResponse(outcome.status, { schema: 1, code: outcome.code, member: outcome.member } satisfies WriteRefusal, UNCACHED)
    }
    if (!reaches(writer, names)) {
      return refuse(refused(403, 'scope'))
    }
    const body = await request.body.json(kind.maxBytes)
    const bytes = (await request.body.bytes(kind.maxBytes)).length
    const run = async (): Promise<ServiceResponse> => {
      const state = stateStore(service.metadata, names.tenant)
      const outcome = await kind.rule({
        state,
        writer,
        ref: names.ref,
        now: service.now(),
        body,
        bytes,
        part: names.part,
        annotate: (key, value) => context.annotate(key, value),
      })
      if (isRefused(outcome)) {
        return refuse(outcome)
      }
      if (outcome.applied || outcome.conflicts.length > 0) {
        await record(outcome.conflicts.length > 0 ? 'conflict' : 'applied', { conflicts: outcome.conflicts.length })
      }
      if (outcome.status === 201) {
        // why: keeping to the count is housekeeping, and a write that was stored is answered as stored whether or not it could be done now
        await retain(state, writer.kind, service.retainRuns).catch((error: unknown) => context.report('retention-failed', error))
      }
      return jsonResponse(
        outcome.status,
        { schema: 1, applied: outcome.applied, conflicts: outcome.conflicts } satisfies WriteAnswer,
        UNCACHED
      )
    }
    return kind.ends(body) ? run() : service.limits.perRun(request, context, run)
  }
  return answer
}
