import { isRunStateName } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** A text with `*` for any run of characters. In a grant's `refPattern`, `{change}` stands for one run of letters, digits, `.`, `_` and `-`, and is captured. The whole claim must match, so a pattern of `*` alone, which would match every claim, is refused. */
export type ClaimPattern = string

/** What a workload may write when its token matches: one role, pinned to a ref and to the pipeline definition the job was read from. */
export type GrantSettings = {
  /** A name for the grant, in the subject: lowercase letters, digits and hyphens. */
  readonly name: string
  /** `runs:main` writes main attempts, the graph, and what the status and the planned base are read from; `runs:change` writes change attempts alone. */
  readonly role: 'runs:main' | 'runs:change'
  /** The claim that holds the ref. */
  readonly refClaim: string
  /** What the ref must match. */
  readonly refPattern: ClaimPattern
  /** The claim that names the pipeline definition the job was read from and the ref it was read at. */
  readonly definitionClaim: string
  /** What that claim must match. */
  readonly definitionPattern: ClaimPattern
  /** The claim whose value must equal the header's `commit`. Null where the issuer has none that does. */
  readonly commitClaim: string | null
}

/** The webhook through which a repository's host tells the service of the runs it queues. */
export type WebhookSettings = {
  /** The environment variable the webhook's secret is read from. Unset, the service takes no delivery for the repository. */
  readonly variable: string
  /** The workflow files whose runs are listed, as the host names them; a run of any other is ignored. */
  readonly workflows: readonly string[]
}

/** One repository an issuer's workloads may write. */
export type RepositorySettings = {
  /** The value the repository claim must have, as text: the issuer's immutable id of the repository. */
  readonly repositoryId: string
  /** The service's name for the repository. */
  readonly tenant: string
  /** What every address of a run's page must begin with. `https` only. */
  readonly runPagePrefix: string
  /** The names a phase of a run may have, in the order a reader is answered them: at most 16. */
  readonly phases: readonly string[]
  /** The grants, tried in order: the first whose ref and definition patterns match decides. */
  readonly grants: readonly GrantSettings[]
  /** The leg whose test tasks' coverage the coverage badges and a project's status read; every repository of one tenant names the same. */
  readonly coverageLeg: string
  /** The webhook of the repository's host, where it tells the service of the runs it queues; none when left out. */
  readonly webhook?: WebhookSettings
}

/** One issuer of workload tokens: a CI host. */
export type IssuerSettings = {
  /** The service's name for this CI host: the host segment of every path its tokens write. */
  readonly host: string
  /** The `iss` of its tokens, as they spell it. */
  readonly issuer: string
  /** The audience a token must be asked for. */
  readonly audience: string
  /** Where its key set is fetched. */
  readonly jwksUri: string
  /** The claim that holds the issuer's immutable id of the repository. */
  readonly repositoryClaim: string
  /** The claim that holds the run's id. */
  readonly runClaim: string
  /** The claim that holds which try of the run a job is. Null where the issuer does not say. */
  readonly attemptClaim: string | null
  /** The longest a token may live, from its `iat` to its `exp`, in milliseconds. Null is ten minutes. */
  readonly maxTokenLifetimeMs: number | null
  /** The repositories its workloads may write. */
  readonly repositories: readonly RepositorySettings[]
}

/** A service key, for a CI host that issues no workload token. It writes change attempts alone, and cannot be bound to one run. */
export type KeySettings = {
  /** The key's name, which is its caller's subject: lowercase letters, digits and hyphens. */
  readonly name: string
  /** The environment variable the secret is read from. */
  readonly variable: string
  /** The service's name for the CI host the key writes for. */
  readonly host: string
  /** The service's name for the repository the key writes. */
  readonly tenant: string
  /** What every address of a run's page must begin with. `https` only. */
  readonly runPagePrefix: string
  /** The names a phase of a run may have, in the order a reader is answered them: at most 16. */
  readonly phases: readonly string[]
}

/** A count of requests over a period. */
export type LimitSettings = {
  /** How many requests one subject may make per period. */
  readonly limit: number
  /** The period, in milliseconds. */
  readonly perMs: number
}

/** The two counts a write is held to. They are part of what makes a contradiction arrive, so they are fixed with the build. */
export type WriteLimitSettings = {
  /** Every write, counted per credential: one token, or one key. */
  readonly perCredential: LimitSettings
  /** A write that ends nothing, counted per run as well. A write that carries an end is never counted here. */
  readonly perRun: LimitSettings
}

/** The structural settings of the service: who may write what, which repositories anyone may read, and the limits of a write. */
export type RunStateSettings = {
  /** The issuers whose workloads may write, each under a host name of its own. */
  readonly issuers: readonly IssuerSettings[]
  /** The service keys, for hosts that issue no workload token. */
  readonly keys: readonly KeySettings[]
  /** The tenants anyone may read. Every read of another tenant answers 404. */
  readonly publicTenants: readonly string[]
  /** The counts a write is held to. */
  readonly writeLimits: WriteLimitSettings
}

/** The longest a token may live when its issuer's settings say nothing, in milliseconds: ten minutes. */
export const DEFAULT_TOKEN_LIFETIME_MS = 600000

// note: A grant's and a key's name, which the kernel also holds a key's name to.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: The address a run's pages begin with: https, visible ASCII, at most 255 characters.
const PAGE_PREFIX = /^https:\/\/[!-~]{1,247}$/

// note: A claim's name, and every other text a setting holds: visible ASCII.
const VISIBLE = /^[!-~]{1,255}$/

// note: A claim pattern of placeholders alone, which pins nothing.
const ONLY_ANY = /^\*+$/

// note: The name of an environment variable, as the kernel's environment declares one.
const VARIABLE = /^[A-Z][A-Z0-9_]{0,63}$/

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
 * Lists what is wrong with where a host's runs of one repository are written.
 *
 * @param at - The path of the settings object.
 * @param place - The tenant, the page prefix and the phases as given.
 * @returns One line per problem.
 */
function placeProblems(at: string, place: Pick<RepositorySettings, 'tenant' | 'runPagePrefix' | 'phases'>): string[] {
  return [
    ...unless(isRunStateName('tenant', place.tenant), `"${at}.tenant" must be a tenant's name.`),
    ...unless(
      PAGE_PREFIX.test(place.runPagePrefix),
      `"${at}.runPagePrefix" must be an https address of at most 255 visible ASCII characters.`
    ),
    ...unless(
      isArray(place.phases) &&
        place.phases.length <= 16 &&
        place.phases.every((phase) => isRunStateName('leg', phase)) &&
        createSet(place.phases).size === place.phases.length,
      `"${at}.phases" must be at most 16 names of lowercase letters, digits and hyphens, each listed once.`
    ),
  ]
}

/**
 * Lists what is wrong with one grant.
 *
 * @param at - The path of the grant.
 * @param grant - The grant as given.
 * @returns One line per problem.
 */
function grantProblems(at: string, grant: GrantSettings): string[] {
  return [
    ...unless(NAME.test(grant.name), `"${at}.name" must be 1 to 32 lowercase letters, digits and hyphens.`),
    ...unless(grant.role === 'runs:main' || grant.role === 'runs:change', `"${at}.role" must be "runs:main" or "runs:change".`),
    ...unless(
      [grant.refClaim, grant.refPattern, grant.definitionClaim, grant.definitionPattern].every((text) => VISIBLE.test(text)),
      `"${at}" must name its two claims and their patterns in visible ASCII.`
    ),
    ...unless(!grant.definitionPattern.includes('{change}'), `"${at}.definitionPattern" must not capture a change request.`),
    ...unless(!ONLY_ANY.test(grant.refPattern), `"${at}.refPattern" must hold more than \`*\`: it would match every ref.`),
    ...unless(
      !ONLY_ANY.test(grant.definitionPattern),
      `"${at}.definitionPattern" must hold more than \`*\`: it would match every pipeline definition.`
    ),
    ...unless(grant.commitClaim === null || VISIBLE.test(grant.commitClaim), `"${at}.commitClaim" must be null or a claim's name.`),
  ]
}

/**
 * Lists what is wrong with a repository's webhook.
 *
 * @param at - The path of the webhook's settings.
 * @param webhook - The webhook as given.
 * @returns One line per problem.
 */
function webhookProblems(at: string, webhook: WebhookSettings): string[] {
  const { workflows } = webhook
  return [
    ...unless(VARIABLE.test(webhook.variable), `"${at}.variable" must be the name of an environment variable.`),
    ...unless(
      isArray(workflows) &&
        workflows.length >= 1 &&
        workflows.every((workflow) => VISIBLE.test(workflow)) &&
        createSet(workflows).size === workflows.length,
      `"${at}.workflows" must be at least one workflow file in visible ASCII, each listed once.`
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
      isRunStateName('host', issuer.host),
      `"${at}.host" must be a host's name: a lowercase letter, then up to 15 lowercase letters and digits.`
    ),
    ...unless(
      [issuer.repositoryClaim, issuer.runClaim, issuer.attemptClaim ?? 'none'].every((claim) => VISIBLE.test(claim)),
      `"${at}" must name its claims in visible ASCII.`
    ),
    ...unless(
      lifetime === null || (isSafeInteger(lifetime) && lifetime >= 1000),
      `"${at}.maxTokenLifetimeMs" must be null or at least 1000.`
    ),
    ...issuer.repositories.flatMap((repository, index) => {
      const here = `${at}.repositories[${index}]`
      return [
        ...unless(/^[!-~]{1,64}$/.test(repository.repositoryId), `"${here}.repositoryId" must be 1 to 64 visible ASCII characters.`),
        ...placeProblems(here, repository),
        ...unless(isRunStateName('leg', repository.coverageLeg), `"${here}.coverageLeg" must be a leg's name.`),
        ...(repository.webhook === undefined ? [] : webhookProblems(`${here}.webhook`, repository.webhook)),
        ...unless(
          createSet(repository.grants.map((grant) => grant.name)).size === repository.grants.length,
          `"${here}.grants" must name each grant once.`
        ),
        ...repository.grants.flatMap((grant, grantIndex) => grantProblems(`${here}.grants[${grantIndex}]`, grant)),
      ]
    }),
  ]
}

/**
 * Lists what is wrong with the settings as a whole: a host named twice, a repository written twice under one host, a webhook's secret two
 * repositories share, a limit that counts nothing.
 *
 * @param settings - The settings as given.
 * @returns One line per problem.
 */
function wholeProblems(settings: RunStateSettings): string[] {
  const hosts = [...settings.issuers.map((issuer) => issuer.host), ...settings.keys.map((key) => key.host)]
  const repositories = settings.issuers.flatMap((issuer) => issuer.repositories)
  const webhooks = repositories.flatMap(({ webhook }) => (webhook === undefined ? [] : [webhook.variable]))
  const { perCredential, perRun } = settings.writeLimits
  return [
    ...unless(createSet(hosts).size === hosts.length, 'Each issuer and each key must have a host name of its own.'),
    ...unless(
      settings.issuers.every(
        (issuer) => createSet(issuer.repositories.map((repository) => repository.tenant)).size === issuer.repositories.length
      ),
      'An issuer must list each tenant once.'
    ),
    ...unless(
      settings.issuers.every(
        (issuer) => createSet(issuer.repositories.map((repository) => repository.repositoryId)).size === issuer.repositories.length
      ),
      'An issuer must list each repository id once.'
    ),
    ...unless(createSet(settings.keys.map((key) => key.name)).size === settings.keys.length, 'Each key must have a name of its own.'),
    ...unless(
      repositories.every(({ webhook }) => webhook === undefined || settings.keys.every((key) => key.variable !== webhook.variable)),
      "A webhook's variable must be no key's variable."
    ),
    // why: a delivery is matched to its repository by the secret that signed it, so a secret two repositories share would let either's webhook write the other's runs
    ...unless(createSet(webhooks).size === webhooks.length, "Each repository's webhook must have a variable of its own."),
    ...unless(
      createSet(repositories.map(({ tenant, coverageLeg }) => `${tenant} ${coverageLeg}`)).size ===
        createSet(repositories.map(({ tenant }) => tenant)).size,
      'Every repository of one tenant must name the same "coverageLeg".'
    ),
    ...unless(
      settings.publicTenants.every((tenant) => isRunStateName('tenant', tenant)),
      '"publicTenants" must hold tenants\' names.'
    ),
    ...unless(
      [perCredential.limit, perCredential.perMs, perRun.limit, perRun.perMs].every((count) => isSafeInteger(count) && count >= 1),
      '"writeLimits" must hold counts and periods of at least 1.'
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
 * @example Refusing two issuers under one host name
 * ```typescript
 * import config from '../service.config'
 * import { settingsProblems } from './settings'
 *
 * const [first] = config.immutable.issuers
 * settingsProblems({ ...config.immutable, issuers: [first, first] })
 * // => ['Each issuer and each key must have a host name of its own.']
 * ```
 */
export function settingsProblems(settings: RunStateSettings): string[] {
  return [
    ...settings.issuers.flatMap((issuer, index) => issuerProblems(`issuers[${index}]`, issuer)),
    ...settings.keys.flatMap((key, index) => [
      ...unless(NAME.test(key.name), `"keys[${index}].name" must be 1 to 32 lowercase letters, digits and hyphens.`),
      ...unless(VARIABLE.test(key.variable), `"keys[${index}].variable" must be the name of an environment variable.`),
      ...unless(isRunStateName('host', key.host), `"keys[${index}].host" must be a host's name.`),
      ...placeProblems(`keys[${index}]`, key),
    ]),
    ...wholeProblems(settings),
  ]
}
