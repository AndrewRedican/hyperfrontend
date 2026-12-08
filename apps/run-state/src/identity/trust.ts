import type { Principal, TokenIssuer } from '@hyperfrontend/server/identity'
import type { RunStateSettings } from '../settings'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { claimMapper, grantSubject } from './claims'

/** Where the runs of one repository on one CI host are written, and what a write there is held to. */
export interface Place {
  /** The service's name for the repository. */
  readonly tenant: string
  /** The service's name for the CI host. */
  readonly host: string
  /** What every address of a run's page begins with. */
  readonly runPagePrefix: string
  /** The names a phase may have, in the order a reader is answered them. */
  readonly phases: readonly string[]
  /** Whether the host's credentials say which try of a run a job is. Where they do not, a try opens only directly above one that is held, and only the first writes a status or the graph. */
  readonly numbered: boolean
}

/** Who is writing, as far as a write is held to it: read off the caller the kernel verified, never off a body. */
export interface Writer {
  /** Where the writer may write. */
  readonly place: Place
  /** The kind of every attempt the writer opens. */
  readonly kind: 'main' | 'change'
  /** The one run the credential may write, or null for a key, which is bound to none. */
  readonly run: string | null
  /** The one try of that run the credential may write, or null where the credential names none. */
  readonly attempt: number | null
  /** The change request a header must name, or null where the credential names none. */
  readonly change: string | null
  /** The commit a header must name, or null where the credential carries none that the header's must equal. */
  readonly commit: string | null
}

/** What the settings say of who may write and where, ready for a request. */
export interface Trust {
  /** The issuers, for the kernel's token verifier. */
  readonly issuers: readonly TokenIssuer[]
  /** Finds where the runs of a repository on a host are written, or null where no settings name the pair. */
  place(tenant: string, host: string): Place | null
  /** Tells whether anyone may read a tenant. */
  isPublic(tenant: string): boolean
  /** The leg whose coverage a tenant's badges and statuses read, or null for a tenant no repository's settings name. */
  coverageLeg(tenant: string): string | null
  /** Reads who is writing off a caller the kernel verified. */
  writerOf(principal: Principal): Writer
}

/** What a grant gives the caller it matched. */
interface Granted {
  /** Where the caller may write. */
  readonly place: Place
  /** The kind of attempt the grant's role writes. */
  readonly kind: 'main' | 'change'
}

/**
 * Reads the scope of one kind off a credential's scopes.
 *
 * @param scopes - The scopes the claim mapping wrote.
 * @param prefix - What the scope starts with.
 * @returns What follows the prefix, or null where the credential has no such scope.
 */
function scopeOf(scopes: readonly string[], prefix: string): string | null {
  const found = scopes.find((scope) => scope.startsWith(prefix))
  return found === undefined ? null : found.slice(prefix.length)
}

/**
 * Reads who is writing off the scopes of a workload's token.
 *
 * @param granted - What the token's grant gives.
 * @param scopes - The scopes the claim mapping wrote: the run and the try, then the change request and the commit where the token has them.
 * @returns Where it may write, its kind, its run and try, and the change request and commit its header must name.
 */
function workloadWriter(granted: Granted, scopes: readonly string[]): Writer {
  // why: this service's claim mapping writes the run's scope first, as `run:<host>/<run>:<try>`, and a run's id holds no colon
  const [run, attempt] = (scopes[0] as string).slice(`run:${granted.place.host}/`.length).split(':') as [string, string]
  return freeze({
    ...granted,
    run,
    attempt: attempt === '*' ? null : parseInt(attempt, 10),
    change: scopeOf(scopes, 'change:'),
    commit: scopeOf(scopes, 'commit:'),
  })
}

/**
 * Builds, from the structural settings, what every request asks of them: the issuers for the token verifier, where each host's runs of
 * each repository are written, which tenants anyone may read, and who a verified caller is as a writer.
 *
 * @param settings - The immutable section, already checked.
 * @returns The trust, frozen.
 *
 * @example Finding where a host's runs are written
 * ```typescript
 * import config from '../../service.config'
 *
 * const trust = createTrust(config.immutable)
 * trust.place('hyperfrontend', 'github')?.numbered // => true
 * trust.place('hyperfrontend', 'elsewhere') // => null
 * ```
 */
export function createTrust(settings: RunStateSettings): Trust {
  const places = createMap<string, Place>()
  const grants = createMap<string, Granted>()
  const keys = createMap<string, Granted>()
  const coverageLegs = createMap<string, string>()
  for (const issuer of settings.issuers) {
    for (const { tenant, runPagePrefix, phases, repositoryId, grants: granted, coverageLeg } of issuer.repositories) {
      coverageLegs.set(tenant, coverageLeg)
      const place: Place = freeze({ tenant, host: issuer.host, runPagePrefix, phases, numbered: issuer.attemptClaim !== null })
      places.set(`${tenant} ${issuer.host}`, place)
      for (const grant of granted) {
        const kind = grant.role === 'runs:main' ? 'main' : 'change'
        grants.set(`${issuer.issuer} ${grantSubject(issuer.host, repositoryId, grant.name)}`, { place, kind })
      }
    }
  }
  for (const { name, tenant, host, runPagePrefix, phases } of settings.keys) {
    const place: Place = freeze({ tenant, host, runPagePrefix, phases, numbered: false })
    places.set(`${tenant} ${host}`, place)
    keys.set(name, { place, kind: 'change' })
  }
  return freeze({
    issuers: settings.issuers.map((entry) => ({
      issuer: entry.issuer,
      audience: entry.audience,
      jwksUri: entry.jwksUri,
      mapClaims: claimMapper(entry),
    })),
    place: (tenant: string, host: string) => places.get(`${tenant} ${host}`) ?? null,
    isPublic: (tenant: string) => settings.publicTenants.includes(tenant),
    coverageLeg: (tenant: string) => coverageLegs.get(tenant) ?? null,
    writerOf: (principal: Principal): Writer => {
      const { scopes } = principal.credential
      // why: a caller reaches here only through this service's own claim mapping or its own keys, so its grant is one the maps hold; a caller of any other making fails the request
      // why: a key's caller carries no scope, and a workload's always carries its run
      return scopes === null
        ? freeze({ ...(keys.get(principal.subject) as Granted), run: null, attempt: null, change: null, commit: null })
        : workloadWriter(grants.get(`${principal.issuer} ${principal.subject}`) as Granted, scopes)
    },
  })
}
