import type { QueuedRun } from '@hyperfrontend/forge/runs'
import type { Route, ServiceRequest, ServiceResponse, Step, StepContext } from '@hyperfrontend/server'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Queueing } from '../../writes/queued'
import { verifyGithubWebhook } from '@hyperfrontend/forge/github'
import { checkWire, isRunStateName } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { httpError, jsonResponse, route } from '@hyperfrontend/server'
import { stateStore } from '../../state/store'
import { complete, enqueue } from '../../writes/queued'
import { attemptId } from '../../writes/support'
import { attemptOf, queuedRunOf } from './delivery'

/** A repository whose host tells the service of the runs it queues: its settings, and the webhook's secret. */
export interface DeliveryHook {
  /** The service's name for the repository. */
  readonly tenant: string
  /** The service's name for the CI host, which its issuer's settings give. */
  readonly host: string
  /** The host's id of the repository, as text. */
  readonly repositoryId: string
  /** What every address of a run's page begins with. */
  readonly runPagePrefix: string
  /** The workflow files whose runs are listed, as the host names them. */
  readonly workflows: readonly string[]
  /** The webhook's secret. */
  readonly secret: string
}

/** What the route of the host's deliveries is made with. */
export interface DeliveryService {
  /** Where every document is kept. */
  readonly metadata: MetadataStore
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Every repository whose secret is set, of every tenant. */
  readonly hooks: readonly DeliveryHook[]
  /** The count of deliveries of one repository. */
  readonly deliveries: (tenant: string, repositoryId: string) => Step
}

/** A member of a delivery's JSON body, of any shape until it is checked. */
type Member = Readonly<Record<string, unknown>>

/** The names a delivery's path carries. */
type DeliveryParams = Readonly<Record<string, string | undefined>>

// note: The most a delivery's body may weigh: 256 KiB, a little above the most the host sends.
const MAX_DELIVERY_BYTES = 262144

// note: What an answer to a delivery never is: kept by a cache.
const UNCACHED = { 'Cache-Control': 'no-store' }

// note: The answer to a delivery that changed nothing.
const IGNORED: ServiceResponse = { status: 204, headers: UNCACHED, body: null }

/**
 * Tells whether a value of a delivery's body is an object with members.
 *
 * @param value - Any value of the body.
 * @returns `true` for an object that is no list.
 */
function isMember(value: unknown): value is Member {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Refuses a delivery whose run does not hold to the run model, with the member that fails.
 *
 * @param member - The member of the queued run that failed, as a path.
 * @returns 422 `invalid`.
 */
function invalid(member: string): ServiceResponse {
  return jsonResponse(422, { schema: 1, code: 'invalid', member }, UNCACHED)
}

/**
 * Reads the body of a workflow run's delivery, whose signature holds, and holds it to the repository whose secret signed it.
 *
 * @param request - The delivery.
 * @param hook - The repository the delivery is signed for.
 * @returns The body, parsed, or null for any other event, whose body is not read.
 */
async function workflowRunOf(request: ServiceRequest<DeliveryParams>, hook: DeliveryHook): Promise<Member | null> {
  if (request.headers['x-github-event'] !== 'workflow_run') {
    return null
  }
  const payload = await request.body.json(MAX_DELIVERY_BYTES)
  if (!isMember(payload) || !isMember(payload['repository']) || String(payload['repository']['id']) !== hook.repositoryId) {
    throw httpError(403, 'repository-differs')
  }
  return payload
}

/**
 * Applies a `workflow_run` delivery whose signature and repository hold: `requested` lists the run, `completed` takes it off and holds its
 * attempt as ended, and any other action changes nothing.
 *
 * @param service - What the route is made with.
 * @param hook - The repository the delivery is signed for.
 * @param payload - The delivery's body, parsed.
 * @param context - The request's context, annotated with what was done.
 * @returns 202 for a run stored or removed, 204 for a delivery that changed no list, or 422 for a run that does not hold to the run model.
 */
async function apply(service: DeliveryService, hook: DeliveryHook, payload: Member, context: StepContext): Promise<ServiceResponse> {
  const run = payload['workflow_run']
  if (!isMember(run) || !hook.workflows.includes(run['path'] as string)) {
    return IGNORED
  }
  const now = service.now()
  const state = stateStore(service.metadata, hook.tenant)
  let done: Queueing
  let ref: QueuedRun['ref']
  if (payload['action'] === 'requested') {
    const queued = queuedRunOf(run, hook.host, hook.repositoryId)
    const problem = checkWire('queued', { schema: 1, runs: [queued] }, { now, runPagePrefix: hook.runPagePrefix })
    if (problem !== null) {
      return invalid((problem.member as string).slice('runs[0].'.length))
    }
    ref = queued.ref
    done = await enqueue(state, queued, now)
  } else if (payload['action'] === 'completed') {
    ref = attemptOf(run, hook.host)
    if (!isRunStateName('run', ref.run) || typeof ref.attempt !== 'number' || !isRunStateName('attempt', `${ref.attempt}`)) {
      return invalid('ref')
    }
    done = await complete(state, ref, now)
  } else {
    return IGNORED
  }
  if (done === 'ignored') {
    return IGNORED
  }
  context.annotate('queued', done)
  context.annotate('run', attemptId(ref))
  return { status: 202, headers: UNCACHED, body: null }
}

/**
 * Finds the repository whose secret signed a delivery, asking each of the tenant's in the order of the settings.
 *
 * @param hooks - The tenant's repositories whose secret is set.
 * @param headers - The delivery's headers.
 * @param body - The delivery's body, as it arrived.
 * @returns The first repository whose secret signed it, or undefined for none.
 */
async function signerOf(
  hooks: readonly DeliveryHook[],
  headers: ServiceRequest['headers'],
  body: Uint8Array
): Promise<DeliveryHook | undefined> {
  for (const hook of hooks) {
    // why: one at a time and the first that matches, as the settings order them
    if (await verifyGithubWebhook(headers, body, hook.secret)) return hook
  }
  return undefined
}

/**
 * Builds the route the CI host delivers its workflow runs' events to: `POST /v1/{tenant}/hosts/github/events`, signed with the secret of the
 * repository's webhook. It takes no workload token, so it is counted by repository instead: 120 deliveries a minute. Each check ends the
 * request: 404 for a tenant no repository with a secret is set for, 413 for a body over 256 KiB, 401 for a signature no such repository's
 * secret makes, 403 for a workflow run's body that names another repository, 429 past the count, 204 for a ping and for any event but a
 * workflow run's, and 204 for a run of a workflow that is not listed. A run the host queued is listed until its attempt opens, the host says it ended, or six hours pass.
 *
 * @param service - What the route is made with.
 * @returns The route, by name, for the kernel's router.
 *
 * @example Mounting the route beside the reads
 * ```typescript
 * import { router } from '@hyperfrontend/server'
 *
 * declare const service: DeliveryService
 *
 * const routes = router({ ...githubEventRoutes(service) })
 * // a requested workflow_run of a listed workflow answers 202, and GET /v1/<tenant>/queued lists it
 * ```
 */
export function githubEventRoutes(service: DeliveryService): Record<string, Route> {
  const byTenant = createMap<string, DeliveryHook[]>()
  for (const hook of service.hooks) {
    byTenant.set(hook.tenant, [...(byTenant.get(hook.tenant) ?? []), hook])
  }
  const deliver = async (request: ServiceRequest<DeliveryParams>, context: StepContext): Promise<ServiceResponse> => {
    const hooks = byTenant.get(request.params['tenant'] as string)
    if (hooks === undefined) {
      throw httpError(404, 'not-found')
    }
    const body = await request.body.bytes(MAX_DELIVERY_BYTES)
    const hook = await signerOf(hooks, request.headers, body)
    if (hook === undefined) {
      throw httpError(401, 'signature-invalid')
    }
    // why: the body is verified already, so a delivery that names another repository is refused before it is counted against this one
    const payload = await workflowRunOf(request, hook)
    return service.deliveries(hook.tenant, hook.repositoryId)(request, context, async () =>
      payload === null ? IGNORED : apply(service, hook, payload, context)
    )
  }
  return { githubEvents: route('POST', '/v1/:tenant/hosts/github/events', deliver) }
}
