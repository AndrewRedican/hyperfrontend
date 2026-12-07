import type { ArtifactHostSettings, GrantSettings, IssuerSettings, NameSettings, Role, TenantSettings } from './settings'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { KEY_HOST, workloadReference } from './settings'
import { isName, isPackageName, isVersion } from './wire/names'

// note: A CI host's name in the service.
const HOST = /^[a-z][a-z0-9]{0,15}$/

// note: A grant's and a key's name, which the kernel also holds a key's name to.
const SHORT_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: The name of an environment variable, as the kernel's environment declares one.
const VARIABLE = /^[A-Z][A-Z0-9_]{0,63}$/

// note: A claim's name and every other text a setting holds: visible ASCII.
const VISIBLE = /^[!-~]{1,255}$/

// note: A subject as the kernel takes one: visible ASCII, at most 255 characters.
const SUBJECT = /^[!-~]{1,255}$/

// note: Visible ASCII of any length, which a repository's id and an address are written in.
const VISIBLE_TEXT = /^[!-~]+$/

// note: The longest repository id a claim can carry.
const LONGEST_REPOSITORY_ID = 1024

// note: The loopback hosts the token verifier takes over plain http, each followed by a port, a path or nothing.
const LOOPBACK_ORIGINS = ['http://localhost', 'http://127.0.0.1', 'http://[::1]']

// note: The bounds of the settings: how long the service takes to read its own settings, and what the kernel takes at start.
const MOST = { issuers: 16, keys: 32, tenants: 64, names: 256, pins: 16 }

// note: The least and the most bytes a tenant may hold.
const QUOTA = { least: 1048576, most: 1099511627776 }

/** What a caller's reference resolves to: the tenant it acts in and its role. */
type ResolvedCaller = {
  /** The tenant the caller acts in. */
  readonly tenant: string
  /** The caller's one role. */
  readonly role: Role
}

/**
 * Lists a problem when a test fails.
 *
 * @param holds - Whether the setting holds.
 * @param problem - What to say when it does not: the setting's path and its rule, never its value.
 * @returns No line, or the one line.
 */
function unless(holds: boolean, problem: string): string[] {
  return holds ? [] : [problem]
}

/**
 * Tells whether a text is an address the token verifier fetches from or names an issuer by: https, or http on a loopback host.
 *
 * @param text - The address as the settings write it.
 * @returns `true` for visible ASCII that opens with `https://` and a host, or with a loopback host over http.
 */
function isAddress(text: string): boolean {
  return (
    VISIBLE_TEXT.test(text) &&
    ((text.startsWith('https://') && text.length > 'https://'.length) ||
      LOOPBACK_ORIGINS.some((origin) => text.startsWith(origin) && ['', ':', '/'].includes(text.charAt(origin.length))))
  )
}

/**
 * Tells whether every text of a list is different.
 *
 * @param texts - Names that must each appear once.
 * @returns `true` where none repeats.
 */
function distinct(texts: readonly string[]): boolean {
  return createSet(texts).size === texts.length
}

/**
 * Lists what is wrong with one grant, and whether an earlier grant of its repository already takes every token it would.
 *
 * @param at - The path of the grant.
 * @param grant - The grant as given.
 * @param earlier - The grants listed before it in its repository.
 * @returns One line per problem.
 */
function grantProblems(at: string, grant: GrantSettings, earlier: readonly GrantSettings[]): string[] {
  const pins = entries(grant.claims)
  return [
    ...unless(SHORT_NAME.test(grant.name), `"${at}.name" must be 1 to 32 lowercase letters, digits and hyphens.`),
    ...unless(
      grant.role === 'releases:publish' || grant.role === 'releases:read',
      `"${at}.role" must be "releases:publish" or "releases:read".`
    ),
    ...unless(
      pins.length >= 1 &&
        pins.length <= MOST.pins &&
        pins.every(([claim, text]) => VISIBLE.test(claim) && typeof text === 'string' && text.length >= 1 && text.length <= 1024),
      `"${at}.claims" must pin 1 to 16 claims named in visible ASCII, each to a text of 1 to 1024 characters.`
    ),
    ...unless(
      !earlier.some((before) => entries(before.claims).every(([claim, text]) => grant.claims[claim] === text)),
      `"${at}" pins every claim an earlier grant of its repository pins, with the same texts, so no token can reach it.`
    ),
  ]
}

/**
 * Lists what is wrong with one issuer, its repositories and their grants.
 *
 * @param at - The path of the issuer.
 * @param issuer - The issuer as given.
 * @returns One line per problem.
 */
function issuerProblems(at: string, issuer: IssuerSettings): string[] {
  const lifetime = issuer.maxTokenLifetimeMs
  return [
    ...unless(
      HOST.test(issuer.host) && issuer.host !== KEY_HOST,
      `"${at}.host" must be a lowercase letter, then up to 15 lowercase letters and digits, and never "key".`
    ),
    ...unless(
      isAddress(issuer.issuer) && isAddress(issuer.jwksUri),
      `"${at}" must name its issuer and its key set by https, or http on a loopback host.`
    ),
    ...unless(
      VISIBLE.test(issuer.audience) && VISIBLE.test(issuer.repositoryClaim),
      `"${at}" must name its audience and its repository claim in visible ASCII.`
    ),
    ...unless(
      lifetime === null || (isSafeInteger(lifetime) && lifetime >= 1000),
      `"${at}.maxTokenLifetimeMs" must be null or at least 1000.`
    ),
    ...issuer.repositories.flatMap((repository, index) => {
      const here = `${at}.repositories[${index}]`
      return [
        ...unless(
          VISIBLE_TEXT.test(repository.repositoryId) && repository.repositoryId.length <= LONGEST_REPOSITORY_ID,
          `"${here}.repositoryId" must be 1 to 1024 visible ASCII characters.`
        ),
        ...unless(isName(repository.tenant), `"${here}.tenant" must be a tenant's name.`),
        ...unless(distinct(repository.grants.map((grant) => grant.name)), `"${here}.grants" must name each grant once.`),
        ...repository.grants.flatMap((grant, grantIndex) => [
          ...grantProblems(`${here}.grants[${grantIndex}]`, grant, repository.grants.slice(0, grantIndex)),
          ...unless(
            SUBJECT.test(workloadReference(issuer.host, repository.repositoryId, grant.name)),
            `"${here}.grants[${grantIndex}]" must make a subject of at most 255 visible ASCII characters.`
          ),
        ]),
      ]
    }),
  ]
}

/**
 * Lists what is wrong with one name of a tenant.
 *
 * @param at - The path of the name.
 * @param name - The name as given.
 * @returns One line per problem.
 */
function nameProblems(at: string, name: NameSettings): string[] {
  return [
    ...unless(isName(name.name), `"${at}.name" must be 1 to 63 lowercase letters, digits and hyphens.`),
    ...unless(isPackageName(name.package), `"${at}.package" must be a package name npm takes for a new package.`),
    ...unless(name.visibility === 'public' || name.visibility === 'private', `"${at}.visibility" must be "public" or "private".`),
    ...unless(
      isArray(name.withdrawn) && name.withdrawn.every((version) => typeof version === 'string' && isVersion(version)),
      `"${at}.withdrawn" must list versions the host takes.`
    ),
  ]
}

/**
 * Lists what is wrong with the tenants, each with its quota and names.
 *
 * @param tenants - The tenants as given.
 * @returns One line per problem.
 */
function tenantProblems(tenants: readonly TenantSettings[]): string[] {
  return tenants.flatMap((tenant, index) => {
    const at = `tenants[${index}]`
    return [
      ...unless(isName(tenant.tenant), `"${at}.tenant" must be a tenant's name.`),
      ...unless(
        isSafeInteger(tenant.quotaBytes) && tenant.quotaBytes >= QUOTA.least && tenant.quotaBytes <= QUOTA.most,
        `"${at}.quotaBytes" must be a whole number from 1048576 to 1099511627776.`
      ),
      ...unless(tenant.names.length <= MOST.names, `"${at}.names" must hold at most 256 names.`),
      ...unless(distinct(tenant.names.map((name) => name.name)), `"${at}.names" must name each name once.`),
      ...unless(distinct(tenant.names.map((name) => name.package)), `"${at}.names" must give each package to one name.`),
      ...tenant.names.flatMap((name, nameIndex) => nameProblems(`${at}.names[${nameIndex}]`, name)),
    ]
  })
}

/**
 * Lists what is wrong with whom the names list: every reference must resolve to a caller of the name's own tenant with the role its list needs.
 *
 * @param settings - The settings as given.
 * @returns One line per problem.
 */
function referenceProblems(settings: ArtifactHostSettings): string[] {
  const callers = createMap<string, ResolvedCaller>()
  for (const issuer of settings.issuers) {
    for (const repository of issuer.repositories) {
      for (const grant of repository.grants) {
        callers.set(workloadReference(issuer.host, repository.repositoryId, grant.name), { tenant: repository.tenant, role: grant.role })
      }
    }
  }
  for (const key of settings.keys) {
    callers.set(`${KEY_HOST}:${key.name}`, { tenant: key.tenant, role: key.role })
  }
  const resolves = (reference: string, tenant: string, role: Role): boolean => {
    const caller = callers.get(reference)
    return caller?.tenant === tenant && caller.role === role
  }
  return settings.tenants.flatMap((tenant, index) =>
    tenant.names.flatMap((name, nameIndex) => {
      const at = `tenants[${index}].names[${nameIndex}]`
      return [
        ...unless(
          name.publishers.every((reference) => resolves(reference, tenant.tenant, 'releases:publish')),
          `"${at}.publishers" must name callers of its tenant with role "releases:publish".`
        ),
        ...unless(
          name.readers.every((reference) => resolves(reference, tenant.tenant, 'releases:read')),
          `"${at}.readers" must name callers of its tenant with role "releases:read".`
        ),
      ]
    })
  )
}

/**
 * Lists what is wrong with the settings as a whole: their bounds, what must be unique, and the tenants callers act in.
 *
 * @param settings - The settings as given.
 * @returns One line per problem.
 */
function wholeProblems(settings: ArtifactHostSettings): string[] {
  const { issuers, keys: keyed, tenants, publishLimits } = settings
  const known = tenants.map((tenant) => tenant.tenant)
  const acting = [
    ...issuers.flatMap((issuer) => issuer.repositories.map((repository) => repository.tenant)),
    ...keyed.map((key) => key.tenant),
  ]
  const { perCredential, perName } = publishLimits
  return [
    ...unless(issuers.length + keyed.length >= 1, 'The settings must hold at least one issuer or one key.'),
    ...unless(issuers.length <= MOST.issuers, '"issuers" must hold at most 16 issuers.'),
    ...unless(keyed.length <= MOST.keys, '"keys" must hold at most 32 keys.'),
    ...unless(tenants.length <= MOST.tenants, '"tenants" must hold at most 64 tenants.'),
    ...unless(distinct(issuers.map((issuer) => issuer.host)), 'Each issuer must have a host name of its own.'),
    ...unless(distinct(issuers.map((issuer) => issuer.issuer)), 'Each issuer must be listed once.'),
    ...unless(distinct(keyed.map((key) => key.name)), 'Each key must have a name of its own.'),
    ...unless(distinct(keyed.map((key) => key.variable)), 'Each key must read a variable of its own.'),
    ...unless(distinct(known), 'Each tenant must be listed once.'),
    ...unless(
      acting.every((tenant) => known.includes(tenant)),
      'Every tenant a repository or a key acts in must be listed in "tenants".'
    ),
    ...unless(
      [perCredential.limit, perCredential.perMs, perName.limit, perName.perMs].every((count) => isSafeInteger(count) && count >= 1),
      '"publishLimits" must hold counts and periods of at least 1.'
    ),
  ]
}

/**
 * Lists what is wrong with the structural settings of the service, so a build that cannot hold its rules refuses to start.
 * A line names a setting by its path and states its rule; it never holds a value.
 *
 * @param settings - The immutable section the service is built with.
 * @returns One line per problem, none for settings that hold.
 *
 * @example Refusing a name that lists a caller of another tenant
 * ```typescript
 * import config from '../service.config'
 * import { settingsProblems } from './settings-problems'
 *
 * settingsProblems(config.immutable) // => []
 * ```
 */
export function settingsProblems(settings: ArtifactHostSettings): string[] {
  return [
    ...settings.issuers.flatMap((issuer, index) => issuerProblems(`issuers[${index}]`, issuer)),
    ...settings.keys.flatMap((key, index) => [
      ...unless(SHORT_NAME.test(key.name), `"keys[${index}].name" must be 1 to 32 lowercase letters, digits and hyphens.`),
      ...unless(VARIABLE.test(key.variable), `"keys[${index}].variable" must be the name of an environment variable.`),
      ...unless(isName(key.tenant), `"keys[${index}].tenant" must be a tenant's name.`),
      ...unless(
        key.role === 'releases:publish' || key.role === 'releases:read',
        `"keys[${index}].role" must be "releases:publish" or "releases:read".`
      ),
    ]),
    ...tenantProblems(settings.tenants),
    ...referenceProblems(settings),
    ...wholeProblems(settings),
  ]
}
