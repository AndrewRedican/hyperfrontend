import type { LineCount, Theme } from '@hyperfrontend/badges'
import type { ProjectStatus } from '@hyperfrontend/forge/runs'
import type { Route, ServiceRequest } from '@hyperfrontend/server'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Trust } from '../identity/trust'
import type { Reckoning } from '../state/derive'
import type { StoredCoverage, StoredGraph, StoredStatus } from '../state/documents'
import type { Held, StateStore } from '../state/store'
import type { BadgeCache } from './badge-cache'
import type { HeldNames } from './held'
import { buildBadge, coverageBadge } from '@hyperfrontend/badges'
import { isRunStateName } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError, route } from '@hyperfrontend/server'
import { stateStore } from '../state/store'
import { answerBadge, drawn } from './cache'
import { listView } from './views'

/** What the badge reads are made with. */
export interface BadgeService {
  /** Where every document is kept. */
  readonly metadata: MetadataStore
  /** Which tenants anyone may read, and each one's coverage leg. */
  readonly trust: Trust
  /** The names of the projects each tenant holds a document of. */
  readonly held: HeldNames
  /** The images drawn from the store, each kept until it is due to be drawn again. */
  readonly cache: BadgeCache
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** How long after its last change an attempt without an end reads as abandoned, in milliseconds. */
  readonly abandonedAfterMs: number
}

/** What a badge's query names. */
interface Query {
  /** The project, or null for the repository's own badge. */
  readonly project: string | null
  /** The look. */
  readonly theme: Theme
}

/** What one badge request asks for, once its query holds. */
interface Asked {
  /** The tenant's documents. */
  readonly state: StateStore
  /** The tenant. */
  readonly tenant: string
  /** The project, or null for the repository's own badge. */
  readonly project: string | null
  /** The look. */
  readonly theme: Theme
}

// note: how many main attempts the repository's build badge walks past before it says nothing is known
const MOST_ATTEMPTS = 20

/**
 * Reads the query of a badge request, which may name the project and the look and nothing else: `theme` absent or `dark`, each name at most
 * once. Anything else is refused, so the images a service can be asked for are a finite set.
 *
 * @param url - The request's target as it arrived.
 * @returns The project, or null where none is named, and the look.
 * @throws {HttpError} 400 `name-invalid` for any other name, a repeated one, another look or a project's name out of shape.
 */
function readQuery(url: string): Query {
  const at = url.indexOf('?')
  const pairs = at === -1 ? [] : url.slice(at + 1).split('&')
  const found = createMap<string, string>()
  for (const pair of pairs) {
    const equals = pair.indexOf('=')
    const name = equals === -1 ? pair : pair.slice(0, equals)
    const value = equals === -1 ? '' : pair.slice(equals + 1)
    if (found.has(name) || (name !== 'project' && name !== 'theme')) throw httpError(400, 'name-invalid')
    found.set(name, value)
  }
  const theme = found.get('theme')
  if (theme !== undefined && theme !== 'dark') throw httpError(400, 'name-invalid')
  const encoded = found.get('project')
  let project: string | null = null
  if (encoded !== undefined) {
    try {
      project = decodeURIComponent(encoded.replace(/\+/g, ' '))
    } catch {
      throw httpError(400, 'name-invalid')
    }
    if (!isRunStateName('project', project)) throw httpError(400, 'name-invalid')
  }
  return { project, theme: theme === undefined ? 'plain' : 'dark' }
}

/**
 * The names of the projects of the newest graph a main run wrote, from the explorer document the pipeline writes as its body.
 *
 * @param graph - The graph held, or null.
 * @returns The names, or null where no graph is held or its body names no projects.
 */
function graphProjects(graph: StoredGraph | null): ReadonlySet<string> | null {
  const body = graph?.document.body
  const projects = typeof body === 'object' && body !== null ? (body as Readonly<Record<string, unknown>>)['projects'] : undefined
  if (!isArray(projects)) return null
  const named = projects.map((project) =>
    typeof project === 'object' && project !== null ? (project as Readonly<Record<string, unknown>>)['name'] : null
  )
  return createSet(named.filter((name): name is string => typeof name === 'string'))
}

/**
 * Builds the badge reads: a project's build and coverage badges and the repository's, each in two looks. A name no write has given a
 * document is answered with one of four images made once, without reading the store or the cache; a held name's image and the repository's
 * are drawn from the store when the cache says they are due. No badge read is counted against a client's address.
 *
 * @param service - What the reads are made with.
 * @returns The routes, by name, for the kernel's router.
 *
 * @example Mounting the badge reads beside the others
 * ```typescript
 * import { router } from '@hyperfrontend/server'
 *
 * declare const service: BadgeService
 *
 * router(badgeRoutes(service))
 * // GET /v1/acme-app/coverage.svg?project=lib-forge&theme=dark answers the project's coverage in the dark look
 * ```
 */
export function badgeRoutes(service: BadgeService): Record<string, Route> {
  const constant = {
    build: { plain: drawn(buildBadge('unknown', 'plain')), dark: drawn(buildBadge('unknown', 'dark')) },
    coverage: { plain: drawn(coverageBadge(null, 'plain')), dark: drawn(coverageBadge(null, 'dark')) },
  }
  const clock = (): Reckoning => ({ now: service.now(), abandonedAfterMs: service.abandonedAfterMs })
  const cached = (key: string, draw: () => Promise<string>): ReturnType<BadgeCache['get']> => service.cache.get(key, draw)
  const ask = (request: ServiceRequest): Asked => {
    const tenant = request.params['tenant'] as string
    if (!isRunStateName('tenant', tenant)) throw httpError(400, 'name-invalid')
    if (!service.trust.isPublic(tenant)) throw httpError(404, 'not-found')
    return { state: stateStore(service.metadata, tenant), tenant, ...readQuery(request.url) }
  }
  const repositoryStatus = async (state: StateStore): Promise<ProjectStatus['status']> => {
    const { runs } = await listView(state, { collection: 'by-time', prefix: 'main/', after: undefined, limit: MOST_ATTEMPTS }, clock())
    const outcomes = runs.flatMap((run) => [...run.attempts].reverse().map((attempt) => attempt.outcome)).slice(0, MOST_ATTEMPTS)
    const decided = outcomes.find((outcome) => outcome === 'success' || outcome === 'failure')
    if (decided === undefined) return 'unknown'
    return decided === 'success' ? 'passing' : 'failing'
  }
  const repositoryLines = async ({ state, tenant }: Asked): Promise<LineCount> => {
    const leg = service.trust.coverageLeg(tenant) as string
    const graph = await state.read<StoredGraph>('graph', 'latest')
    const projects = graphProjects(graph === null ? null : graph.value)
    let covered = 0
    let total = 0
    let after: string | undefined
    do {
      const page = await state.list<StoredCoverage>('coverage', `${leg}/`, 200, after)
      for (const { id, value } of page.data) {
        after = id
        if (projects !== null && !projects.has(id.slice(leg.length + 1))) continue
        covered += value.coverage.totals.lines.covered
        total += value.coverage.totals.lines.total
      }
      if (!page.more) after = undefined
    } while (after !== undefined)
    return { covered, total }
  }
  return {
    badge: route('GET', '/v1/:tenant/badge.svg', async (request) => {
      const asked = ask(request)
      const { state, tenant, project, theme } = asked
      if (project === null) {
        return answerBadge(request, await cached(`build|${tenant}||${theme}`, async () => buildBadge(await repositoryStatus(state), theme)))
      }
      if (!service.held.hasStatus(tenant, project)) return answerBadge(request, constant.build[theme])
      return answerBadge(
        request,
        await cached(`build|${tenant}|${project}|${theme}`, async () => {
          // why: a held name has a document, and documents of this kind are never removed
          const held = (await state.read<StoredStatus>('status', project)) as Held<StoredStatus>
          return buildBadge(held.value.status.status, theme)
        })
      )
    }),
    coverageBadge: route('GET', '/v1/:tenant/coverage.svg', async (request) => {
      const asked = ask(request)
      const { state, tenant, project, theme } = asked
      if (project === null) {
        return answerBadge(
          request,
          await cached(`coverage|${tenant}||${theme}`, async () => coverageBadge(await repositoryLines(asked), theme))
        )
      }
      if (!service.held.hasCoverage(tenant, project)) return answerBadge(request, constant.coverage[theme])
      return answerBadge(
        request,
        await cached(`coverage|${tenant}|${project}|${theme}`, async () => {
          // why: a held name has a document, and documents of this kind are never removed
          const held = (await state.read<StoredCoverage>(
            'coverage',
            `${service.trust.coverageLeg(tenant)}/${project}`
          )) as Held<StoredCoverage>
          return coverageBadge(held.value.coverage.totals.lines, theme)
        })
      )
    }),
  }
}
