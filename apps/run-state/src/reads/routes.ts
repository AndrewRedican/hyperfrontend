import type { AttemptRef, GraphDocument, PlannedCommits, ProjectStatus, QueuedRuns, RunPlan } from '@hyperfrontend/forge/runs'
import type { Route, ServiceRequest } from '@hyperfrontend/server'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Place, Trust } from '../identity/trust'
import type { Numbered, Reckoning } from '../state/derive'
import type { StoredCoverage, StoredGraph, StoredOrigin, StoredStatus } from '../state/documents'
import type { StateStore } from '../state/store'
import type { Family, ListQuery } from './views'
import { isRunStateName } from '@hyperfrontend/forge/runs'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { httpError, route } from '@hyperfrontend/server'
import { runSummary } from '../state/derive'
import { retainQueued } from '../state/retention'
import { stateStore } from '../state/store'
import { answerJson } from './cache'
import { attemptView, legsView, listView, loadFamily, resultsView } from './views'

/** What every read of the service is made with. */
export interface ReadService {
  /** Where every document is kept. */
  readonly metadata: MetadataStore
  /** Which tenants anyone may read, and where each host's runs are written. */
  readonly trust: Trust
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** How long after its last change an attempt without an end reads as abandoned, in milliseconds. */
  readonly abandonedAfterMs: number
}

/** A run a read names, found. */
interface Found {
  /** The tenant's documents. */
  readonly state: StateStore
  /** Where the host's runs of the repository are written. */
  readonly place: Place
  /** The run and its attempts. */
  readonly family: Family
  /** The attempt the path names, or the run's newest where it names none. */
  readonly ref: AttemptRef
}

/** The names a read's path may carry. */
type ReadParams = Readonly<Record<string, string | undefined>>

// note: A commit's id, as a query may ask for one.
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

// note: The id of an index entry, which is what a list answers as the place its next page starts.
const CURSOR = /^[A-Za-z0-9._:/@+=~-]{1,256}$/

// note: How many runs a page of a list holds: at most, and where the query does not say.
const MOST_RUNS = 100
const DEFAULT_RUNS = 30

// note: How many commits one question of the planned base may name.
const MOST_COMMITS = 64

/**
 * Refuses a name in a path or a query that fails its shape.
 *
 * @param holds - Whether every name holds.
 * @throws {HttpError} 400 `name-invalid` where one does not.
 */
function shaped(holds: boolean): void {
  if (!holds) {
    throw httpError(400, 'name-invalid')
  }
}

/**
 * Builds the routes of every JSON read: a list of runs, one run, one attempt with its plan, its legs and the results of a leg, which commits a
 * main run published a plan for, a project's status with its coverage, the graph, and the runs the host has queued that have not opened an
 * attempt yet; the badges are drawn by `badgeRoutes`. No read needs a
 * credential. A tenant the settings do not mark public answers 404 to every read, as one that does not exist does, and a name that fails its
 * shape answers 400. Every JSON answer carries a weak entity tag and says how long it may be kept.
 *
 * @param service - What every read is made with.
 * @returns The routes, by name, for the kernel's router.
 *
 * @example Mounting the reads of a service
 * ```typescript
 * import { router } from '@hyperfrontend/server'
 *
 * declare const service: ReadService
 *
 * const reads = router(readRoutes(service))
 * // GET /v1/acme-app/status?project=%40acme%2Fforge answers { schema: 1, project: '@acme/forge', status: 'unknown', ... }
 * ```
 */
export function readRoutes(service: ReadService): Record<string, Route> {
  const clock = (): Reckoning => ({ now: service.now(), abandonedAfterMs: service.abandonedAfterMs })
  const open = (request: ServiceRequest<ReadParams>): StateStore => {
    const tenant = request.params['tenant'] as string
    shaped(isRunStateName('tenant', tenant))
    if (!service.trust.isPublic(tenant)) {
      throw httpError(404, 'not-found')
    }
    return stateStore(service.metadata, tenant)
  }
  const find = async (request: ServiceRequest<ReadParams>): Promise<Found> => {
    const { params } = request
    const host = params['host'] as string
    const run = params['run'] as string
    const { attempt, leg } = params
    const state = open(request)
    shaped(
      isRunStateName('host', host) &&
        isRunStateName('run', run) &&
        (attempt === undefined || isRunStateName('attempt', attempt)) &&
        (leg === undefined || isRunStateName('leg', leg))
    )
    const place = service.trust.place(params['tenant'] as string, host)
    const family = place === null ? null : await loadFamily(state, host, run)
    if (place === null || family === null) {
      throw httpError(404, 'not-found')
    }
    const newest = (family.attempts[family.attempts.length - 1] as Numbered).number
    return { state, place, family, ref: { host, run, attempt: attempt === undefined ? newest : parseInt(attempt, 10) } }
  }
  const listed = (request: ServiceRequest<ReadParams>): ListQuery => {
    const { query } = request
    const [commit, change, kind, after, limit] = ['commit', 'change', 'kind', 'after', 'limit'].map((name) => query.get(name))
    shaped(
      [commit, change, kind].filter((filter) => filter !== null).length <= 1 &&
        (commit === null || OBJECT_ID.test(commit as string)) &&
        (change === null || isRunStateName('change', change as string)) &&
        (kind === null || kind === 'main' || kind === 'change') &&
        (limit === null || (/^[1-9][0-9]{0,2}$/.test(limit as string) && parseInt(limit as string, 10) <= MOST_RUNS))
    )
    const filtered =
      commit !== null
        ? (['by-commit', commit] as const)
        : change !== null
          ? (['by-change', change] as const)
          : (['by-time', kind ?? 'all'] as const)
    const prefix = `${filtered[1]}/`
    shaped(after === null || (CURSOR.test(after as string) && (after as string).startsWith(prefix)))
    return {
      collection: filtered[0],
      prefix,
      after: after ?? undefined,
      limit: limit === null ? DEFAULT_RUNS : parseInt(limit as string, 10),
    }
  }
  const project = (request: ServiceRequest<ReadParams>): string => {
    const name = request.query.get('project') ?? ''
    shaped(isRunStateName('project', name))
    return name
  }
  const status = async (request: ServiceRequest<ReadParams>): Promise<ProjectStatus> => {
    const name = project(request)
    const state = open(request)
    const held = await state.read<StoredStatus>('status', name)
    const covered = await state.read<StoredCoverage>('coverage', `${service.trust.coverageLeg(request.params['tenant'] as string)}/${name}`)
    const coverage = covered === null ? null : covered.value.coverage
    return held === null
      ? { schema: 1, project: name, status: 'unknown', ref: null, commit: null, endedAt: null, coverage }
      : { ...held.value.status, coverage }
  }
  return {
    runs: route('GET', '/v1/:tenant/runs', async (request) =>
      answerJson(request, await listView(open(request), listed(request), clock()), 5)
    ),
    run: route('GET', '/v1/:tenant/runs/:host/:run', async (request) => {
      const { family, ref } = await find(request)
      return answerJson(request, runSummary(ref, family.run, family.attempts, clock()), 5)
    }),
    attempt: route('GET', '/v1/:tenant/runs/:host/:run/attempts/:attempt', async (request) => {
      const { state, place, family, ref } = await find(request)
      const view = await attemptView(state, family, ref, place.phases, clock())
      if (view === null) {
        throw httpError(404, 'not-found')
      }
      return answerJson(request, view, view.status === 'ended' ? 300 : 5)
    }),
    plan: route('GET', '/v1/:tenant/runs/:host/:run/attempts/:attempt/plan', async (request) => {
      const { state, ref } = await find(request)
      const plan = await state.read<RunPlan>('plans', `${ref.host}/${ref.run}/${ref.attempt}`)
      if (plan === null) {
        throw httpError(404, 'not-found')
      }
      return answerJson(request, plan.value, 86400)
    }),
    legs: route('GET', '/v1/:tenant/runs/:host/:run/attempts/:attempt/legs', async (request) => {
      const { family, ref } = await find(request)
      const legs = legsView(family, ref.attempt, clock())
      if (legs === null) {
        throw httpError(404, 'not-found')
      }
      return answerJson(request, { schema: 1, legs }, null)
    }),
    results: route('GET', '/v1/:tenant/runs/:host/:run/attempts/:attempt/legs/:leg/results', async (request) => {
      const { state, family, ref } = await find(request)
      const results = await resultsView(state, family, ref, request.params['leg'] as string, clock())
      if (results === null) {
        throw httpError(404, 'not-found')
      }
      return answerJson(request, results, 300)
    }),
    planned: route('GET', '/v1/:tenant/planned', async (request) => {
      const state = open(request)
      const commits = request.query.getAll('commit')
      shaped(commits.length >= 1 && commits.length <= MOST_COMMITS && commits.every((commit) => OBJECT_ID.test(commit)))
      const planned: string[] = []
      for (const commit of commits) {
        if ((await state.read<StoredOrigin>('planned', commit)) !== null) {
          planned.push(commit)
        }
      }
      const answer: PlannedCommits = { schema: 1, planned }
      return answerJson(request, answer, null)
    }),
    status: route('GET', '/v1/:tenant/status', async (request) => answerJson(request, await status(request), 60)),
    graph: route('GET', '/v1/:tenant/graph', async (request) => {
      const held = await open(request).read<StoredGraph>('graph', 'latest')
      if (held === null) {
        throw httpError(404, 'not-found')
      }
      const document: GraphDocument = held.value.document
      return answerJson(request, document, 60)
    }),
    queued: route('GET', '/v1/:tenant/queued', async (request) => {
      const answer: QueuedRuns = { schema: 1, runs: await retainQueued(open(request), service.now()) }
      return answerJson(request, answer, 5)
    }),
  }
}
