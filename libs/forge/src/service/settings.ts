/* lint-disable workspace/lib-require-jsdoc-example */
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How the instance names itself: the pages' title and header, and the realm of its challenges. */
export type ForgeSite = {
  /** 1 to 64 characters from space to `~`, without `"` or `\`. */
  readonly name: string
  /** 0 to 8 links in every page's foot and on the About page, the operator's policies first. */
  readonly links?: readonly ForgeLink[]
  /** A line or two under the instance's name on the home page and the About page: 1 to 280 characters with no control character. */
  readonly intro?: string
  /** Who runs the instance, as the About page says it. Without it the page says that nobody is named. */
  readonly operator?: ForgeOperator
  /** The text served at `/robots.txt` in place of Forge's own, at most 4,096 bytes. */
  readonly robots?: string
}

/** Whoever runs an instance: a name of 1 to 64 characters, any Unicode but a control, and optionally an `https:` address of theirs. */
export type ForgeOperator = {
  /** What they are called. */
  readonly name: string
  /** Where they are found: an `https:` address. */
  readonly href?: string
}

/** A footer link: a label of 1 to 64 characters, any Unicode but a control, and an `https:` address. */
export type ForgeLink = {
  /** What the link reads. */
  readonly label: string
  /** Where it goes: an `https:` address. */
  readonly href: string
}

/** An owner: an issuer of `signIn` and a subject at it. Every owner may do everything. */
export type ForgeOwner = {
  /** The issuer of one of the providers people sign in at. */
  readonly issuer: string
  /** The person's subject at that issuer, as their profile page shows it. */
  readonly subject: string
}

/** An OpenID Connect provider people sign in at. */
export type ForgeProvider = {
  /** The provider's name in its routes and in the audit: a lower-case letter, then up to 15 lower-case letters, digits and hyphens. */
  readonly name: string
  /** What the sign-in chooser shows: 1 to 64 characters, any Unicode but a control. */
  readonly label: string
  /** The issuer: `https:`, or `http:` on a loopback host. */
  readonly issuer: string
  /** The client's id at the provider. */
  readonly clientId: string
  /** 1 to 10 scopes, `openid` among them. */
  readonly scopes: readonly string[]
  /** The environment variable that holds the client's secret; a public client, which proves itself by PKCE alone, when omitted. */
  readonly variable?: string
}

/** A credential for mirrors: sent as Basic `<username>:<secret>` to its one origin. */
export type ForgeCredential = {
  /** The name a mirror names it by. */
  readonly name: string
  /** The environment variable that holds the secret. */
  readonly variable: string
  /** The one origin it may be sent to, one of `outbound`. */
  readonly origin: string
  /** The user name the host expects beside a token, such as `x-access-token` for GitHub or `oauth2` for GitLab. */
  readonly username: string
}

/** A webhook secret: its name, the variable that holds it, and, while it is being rotated, the variable that holds the value before. */
export type ForgeHookSecret = {
  /** The name a hook names it by. */
  readonly name: string
  /** The environment variable that holds the secret. */
  readonly variable: string
  /** The environment variable that holds the previous secret while it is being rotated. */
  readonly previous?: string
}

/** Counts and retention; each takes its default when omitted. */
export type ForgeLimits = {
  /** Repositories in the instance: 1 to 100,000; 1,000 when omitted. */
  readonly repositories?: number
  /** Profiles, owners excepted: 1 to 100,000; 10,000 when omitted. */
  readonly profiles?: number
  /** Collaborators of one repository: 1 to 10,000; 100 when omitted. */
  readonly collaborators?: number
  /** Hooks of one repository: 1 to 100; 10 when omitted. */
  readonly hooks?: number
  /** Live tokens of one person: 1 to 1,000; 20 when omitted. */
  readonly tokens?: number
  /** The longest a token lives, in days: 1 to 3,660; 366 when omitted. */
  readonly tokenDays?: number
  /** Days after its last sign-in an unattached profile is deleted: 30 to 3,660; 180 when omitted. */
  readonly profileIdleDays?: number
  /** Days a deleted repository is kept: 1 to 3,660; 30 when omitted. */
  readonly trashDays?: number
  /** Daily backup sets kept: 1 to 3,660; 30 when omitted. */
  readonly backupDays?: number
  /** Monthly backup sets kept: 0 to 1,200; 12 when omitted. */
  readonly backupMonths?: number
}

/** The immutable section of a Forge instance: sealed into its build as written, defaults left out. */
export type ForgeSettings = {
  /** Always 1. */
  readonly schema: 1
  /** How the instance names itself. */
  readonly site: ForgeSite
  /** The tenant of every store call and principal, and the name the default shield reports under; `forge` when omitted. Fixed for the life of the instance's data. */
  readonly tenant?: string
  /** 0 to 10 owners, all equal; empty until known. */
  readonly owners: readonly ForgeOwner[]
  /** 1 to 20 namespaces repositories may be created in. */
  readonly namespaces: readonly string[]
  /** 1 to 8 OpenID Connect providers people sign in at. */
  readonly signIn: readonly ForgeProvider[]
  /** 0 to 20 origins Forge may contact for a mirror or a hook: `https:`, or `http:` on a loopback host. */
  readonly outbound: readonly string[]
  /** 0 to 10 credentials for mirrors. */
  readonly credentials: readonly ForgeCredential[]
  /** 0 to 20 webhook secrets. */
  readonly hookSecrets: readonly ForgeHookSecret[]
  /** The prefix of every token; `forge_` when omitted. Fixed for the life of the instance. */
  readonly tokenPrefix?: string
  /** Counts and retention, each its default when omitted. */
  readonly limits?: ForgeLimits
}

/** Every limit, with its default filled in. */
export type ResolvedLimits = { readonly [Name in keyof ForgeLimits]-?: number }

/** The range and the default of each limit. */
export const LIMIT_RANGES: Readonly<Record<keyof ForgeLimits, readonly [min: number, max: number, fallback: number]>> =
  /*#__PURE__*/ freeze({
    repositories: [1, 100000, 1000],
    profiles: [1, 100000, 10000],
    collaborators: [1, 10000, 100],
    hooks: [1, 100, 10],
    tokens: [1, 1000, 20],
    tokenDays: [1, 3660, 366],
    profileIdleDays: [30, 3660, 180],
    trashDays: [1, 3660, 30],
    backupDays: [1, 3660, 30],
    backupMonths: [0, 1200, 12],
  })

/** The tenant when the settings name none. */
export const DEFAULT_TENANT = 'forge'

// note: The token prefix when the settings name none.
const DEFAULT_TOKEN_PREFIX = 'forge_'

/**
 * Reads the tenant of an instance.
 *
 * @param settings - The instance's settings.
 * @returns The settings' tenant, or `forge` when they name none.
 */
export function tenantOf(settings: ForgeSettings): string {
  return settings.tenant ?? DEFAULT_TENANT
}

/**
 * Reads the prefix of an instance's tokens.
 *
 * @param settings - The instance's settings.
 * @returns The settings' prefix, or `forge_` when they name none.
 */
export function tokenPrefixOf(settings: ForgeSettings): string {
  return settings.tokenPrefix ?? DEFAULT_TOKEN_PREFIX
}

/**
 * Reads every limit of an instance, each its default where the settings leave it out.
 *
 * @param settings - The instance's settings.
 * @returns The limits, all present.
 */
export function limitsOf(settings: ForgeSettings): ResolvedLimits {
  const given = settings.limits ?? {}
  return freeze(
    keys(LIMIT_RANGES).reduce<Record<string, number>>((limits, name) => {
      limits[name] = given[name] ?? LIMIT_RANGES[name][2]
      return limits
    }, {})
  ) as ResolvedLimits
}
