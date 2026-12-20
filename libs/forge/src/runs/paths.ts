import type { AttemptRef } from './model'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The paths of the resources the run-state service holds for one repository. A path starts with a slash and has no query. */
export interface RunStatePaths {
  /** The list of runs. */
  readonly runs: string
  /** One run: its newest attempt's summary and every attempt. */
  run(host: string, run: string): string
  /** One attempt. */
  attempt(ref: AttemptRef): string
  /** The plan of an attempt. */
  plan(ref: AttemptRef): string
  /** The legs of an attempt. */
  legs(ref: AttemptRef): string
  /** One leg of an attempt. */
  leg(ref: AttemptRef, leg: string): string
  /** The task reports of one leg. */
  tasks(ref: AttemptRef, leg: string): string
  /** The results of one ended leg. */
  results(ref: AttemptRef, leg: string): string
  /** One phase of an attempt. */
  phase(ref: AttemptRef, phase: string): string
  /** The end of an attempt. */
  end(ref: AttemptRef): string
  /** Which commits a main run published a plan for. */
  readonly planned: string
  /** A project's status. */
  readonly status: string
  /** A project's build badge, or the repository's. */
  readonly badge: string
  /** A project's coverage badge, or the repository's. */
  readonly coverageBadge: string
  /** The graph the newest main run planned from. */
  readonly graph: string
  /** The runs the host has queued that have not opened an attempt yet. */
  readonly queued: string
}

/**
 * Answers the path of every resource the run-state service holds for one repository, so a client and a service write each one alike.
 * Every name is written into its segment percent-encoded, so no name can reach outside it.
 *
 * @param tenant - The service's name for the repository.
 * @returns The paths, frozen.
 *
 * @example Writing the paths a client asks and a service routes
 * ```typescript
 * import { runStatePaths } from '@hyperfrontend/forge/runs'
 *
 * const paths = runStatePaths('acme-app')
 * const ref = { host: 'ci', run: '8127', attempt: 2 }
 *
 * paths.runs // => '/v1/acme-app/runs'
 * paths.attempt(ref) // => '/v1/acme-app/runs/ci/8127/attempts/2'
 * paths.results(ref, 'linux') // => '/v1/acme-app/runs/ci/8127/attempts/2/legs/linux/results'
 * ```
 */
export function runStatePaths(tenant: string): RunStatePaths {
  const root = `/v1/${encodeURIComponent(tenant)}`
  const run = (host: string, id: string): string => `${root}/runs/${encodeURIComponent(host)}/${encodeURIComponent(id)}`
  const attempt = (ref: AttemptRef): string => `${run(ref.host, ref.run)}/attempts/${ref.attempt}`
  const leg = (ref: AttemptRef, name: string): string => `${attempt(ref)}/legs/${encodeURIComponent(name)}`
  return freeze({
    runs: `${root}/runs`,
    run,
    attempt,
    plan: (ref) => `${attempt(ref)}/plan`,
    legs: (ref) => `${attempt(ref)}/legs`,
    leg,
    tasks: (ref, name) => `${leg(ref, name)}/tasks`,
    results: (ref, name) => `${leg(ref, name)}/results`,
    phase: (ref, name) => `${attempt(ref)}/phases/${encodeURIComponent(name)}`,
    end: (ref) => `${attempt(ref)}/end`,
    planned: `${root}/planned`,
    status: `${root}/status`,
    badge: `${root}/badge.svg`,
    coverageBadge: `${root}/coverage.svg`,
    graph: `${root}/graph`,
    queued: `${root}/queued`,
  })
}

/** Which badge an address names, and in which look. */
export interface BadgeOptions {
  /** `build`, whether the newest main run passed, by default; or `coverage`, the lines its test task covered. */
  readonly kind?: 'build' | 'coverage'
  /** `dark` for the look of a page with a dark label ground; left out, the plain look. */
  readonly theme?: 'dark'
}

/**
 * Answers the address of a badge on a run-state service: a project's, or the repository's where no project is named.
 *
 * @param service - The origin of the run-state service.
 * @param tenant - The service's name for the repository.
 * @param project - The project's name, which may hold a slash; null for the repository's own badge.
 * @param options - Which badge, and its look.
 * @returns The address of the image.
 *
 * @example Linking the badge of a project whose name holds a slash
 * ```typescript
 * import { badgeAddress } from '@hyperfrontend/forge/runs'
 *
 * badgeAddress('https://runs.example.com', 'acme-app', '@acme/app-core')
 * // => 'https://runs.example.com/v1/acme-app/badge.svg?project=%40acme%2Fapp-core'
 * ```
 *
 * @example Linking the repository's coverage in the dark look
 * ```typescript
 * import { badgeAddress } from '@hyperfrontend/forge/runs'
 *
 * badgeAddress('https://runs.example.com', 'acme-app', null, { kind: 'coverage', theme: 'dark' })
 * // => 'https://runs.example.com/v1/acme-app/coverage.svg?theme=dark'
 * ```
 */
export function badgeAddress(service: string, tenant: string, project: string | null, options: BadgeOptions = {}): string {
  const origin = service.endsWith('/') ? service.slice(0, -1) : service
  const paths = runStatePaths(tenant)
  const query = [
    ...(project === null ? [] : [`project=${encodeURIComponent(project)}`]),
    ...(options.theme === undefined ? [] : [`theme=${options.theme}`]),
  ]
  return `${origin}${options.kind === 'coverage' ? paths.coverageBadge : paths.badge}${query.length === 0 ? '' : `?${query.join('&')}`}`
}
