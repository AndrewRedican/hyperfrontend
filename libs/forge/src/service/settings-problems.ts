import type {
  ForgeCredential,
  ForgeHookSecret,
  ForgeLimits,
  ForgeLink,
  ForgeOperator,
  ForgeOwner,
  ForgeProvider,
  ForgeSettings,
  ForgeSite,
} from './settings'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { ENVIRONMENT_NAMES } from './environment-names'
import { LIMIT_RANGES } from './settings'
import { isLoopbackHttp, isPlainLabel, parsedUrl } from './text'

const TENANT = /^[a-z][a-z0-9-]{0,31}$/
const NAMESPACE = /^[a-z0-9][a-z0-9-]{0,38}$/
const PROVIDER_NAME = /^[a-z][a-z0-9-]{0,15}$/
const SECRET_NAME = /^[a-z][a-z0-9-]{0,31}$/
const VARIABLE = /^FORGE_[A-Z0-9_]{1,64}$/
const TOKEN_PREFIX = /^[a-z][a-z0-9]{1,14}_$/
const VISIBLE = /^[!-~]{1,255}$/
// note: Printable ASCII without the two characters a quoted string escapes, since the name is the realm of a challenge.
const SITE_NAME = /^(?:(?!["\\])[ -~]){1,64}$/

// note: The namespaces the probe steps answer ahead of the router, so a namespace of either name could never be reached.
const PROBE_PATHS: readonly string[] = /*#__PURE__*/ freeze(['healthz', 'readyz'])

/**
 * Answers a problem unless a condition holds.
 *
 * @param holds - The condition.
 * @param problem - The line to answer when it does not.
 * @returns No line, or the one.
 */
function unless(holds: boolean, problem: string): string[] {
  return holds ? [] : [problem]
}

/**
 * Checks that a value is an object with the members named and no other.
 *
 * @param value - Any value.
 * @param at - Where it sits in the settings, for the lines.
 * @param required - The members it must have.
 * @param optional - The members it may have.
 * @returns The lines of what is wrong: one alone for a value that is not an object at all.
 */
function shapeProblems(value: unknown, at: string, required: readonly string[], optional: readonly string[]): string[] {
  if (typeof value !== 'object' || value === null || isArray(value)) return [`"${at}" must be an object.`]
  const known = [...required, ...optional]
  return [
    ...required.filter((name) => !hasOwn(value, name)).map((name) => `"${at}.${name}" is missing.`),
    ...keys(value)
      .filter((name) => !known.includes(name))
      .map((name) => `"${at}.${name}" is not a setting.`),
  ]
}

/**
 * Checks a list's shape and bounds, then each of its items.
 *
 * @param value - The member.
 * @param at - Where it sits.
 * @param least - The shortest the list may be.
 * @param most - The longest it may be.
 * @param item - The check of one item.
 * @returns The lines of what is wrong.
 */
function listProblems(value: unknown, at: string, least: number, most: number, item: (entry: unknown, here: string) => string[]): string[] {
  if (!isArray(value) || value.length < least || value.length > most) return [`"${at}" must be a list of ${least} to ${most} entries.`]
  return value.flatMap((entry, index) => item(entry, `${at}[${index}]`))
}

/**
 * Tells whether a value is a text that passes a rule.
 *
 * @param value - Any value.
 * @param rule - The pattern the whole text must match.
 * @returns `true` for a string the pattern accepts.
 */
function textOf(value: unknown, rule: RegExp): boolean {
  return typeof value === 'string' && rule.test(value)
}

/**
 * Tells whether a value is an origin Forge may contact: `https:`, or `http:` on a loopback host, with no path, query or user.
 *
 * @param value - Any value.
 * @returns `true` for such an origin, written as its own origin.
 */
function isOutboundOrigin(value: unknown): boolean {
  const url = parsedUrl(value)
  return url !== null && url.origin === value && (url.protocol === 'https:' || isLoopbackHttp(url))
}

/**
 * Tells whether a value is an issuer Forge may sign people in at: `https:`, or `http:` on a loopback host.
 *
 * @param value - Any value.
 * @returns `true` for such an issuer.
 */
function isIssuer(value: unknown): boolean {
  const url = parsedUrl(value)
  return url !== null && url.username === '' && url.password === '' && (url.protocol === 'https:' || isLoopbackHttp(url))
}

/**
 * Tells whether a value is a text within a length that holds no control character.
 *
 * @param value - Anything.
 * @param most - The most characters it may have.
 * @returns `true` for such a text of at least one character.
 */
function isPlainText(value: unknown, most: number): boolean {
  if (typeof value !== 'string' || value.length < 1 || value.length > most) return false
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false
  }
  return true
}

/**
 * Checks who runs the instance.
 *
 * @param operator - The member `site.operator`.
 * @returns The lines of what is wrong.
 */
function operatorProblems(operator: unknown): string[] {
  const shape = shapeProblems(operator, 'site.operator', ['name'], ['href'])
  if (shape.length > 0) return shape
  const { name, href } = operator as ForgeOperator
  return [
    ...unless(isPlainLabel(name), '"site.operator.name" must be 1 to 64 characters with no control character.'),
    ...unless(href === undefined || parsedUrl(href)?.protocol === 'https:', '"site.operator.href" must be an https address.'),
  ]
}

/**
 * Checks the site.
 *
 * @param site - The member `site`.
 * @returns The lines of what is wrong.
 */
function siteProblems(site: unknown): string[] {
  const shape = shapeProblems(site, 'site', ['name'], ['links', 'robots', 'intro', 'operator'])
  if (shape.length > 0) return shape
  const { name, links = [], robots = '', intro, operator } = site as ForgeSite
  return [
    ...unless(textOf(name, SITE_NAME), '"site.name" must be 1 to 64 characters from space to "~", without \'"\' or "\\".'),
    ...listProblems(links, 'site.links', 0, 8, (link, here) => {
      const linkShape = shapeProblems(link, here, ['label', 'href'], [])
      if (linkShape.length > 0) return linkShape
      const { label, href } = link as ForgeLink
      return [
        ...unless(isPlainLabel(label), `"${here}.label" must be 1 to 64 characters with no control character.`),
        ...unless(parsedUrl(href)?.protocol === 'https:', `"${here}.href" must be an https address.`),
      ]
    }),
    ...unless(
      typeof robots === 'string' && createTextEncoder().encode(robots).length <= 4096,
      '"site.robots" must be a text of at most 4,096 bytes.'
    ),
    ...unless(intro === undefined || isPlainText(intro, 280), '"site.intro" must be 1 to 280 characters with no control character.'),
    ...(operator === undefined ? [] : operatorProblems(operator)),
  ]
}

/**
 * Checks the providers people sign in at.
 *
 * @param providers - The member `signIn`.
 * @returns The lines of what is wrong.
 */
function providerProblems(providers: unknown): string[] {
  const items = listProblems(providers, 'signIn', 1, 8, (provider, here) => {
    const shape = shapeProblems(provider, here, ['name', 'label', 'issuer', 'clientId', 'scopes'], ['variable'])
    if (shape.length > 0) return shape
    const { name, label, issuer, clientId, scopes } = provider as ForgeProvider
    return [
      ...unless(
        textOf(name, PROVIDER_NAME),
        `"${here}.name" must be a lower-case letter, then up to 15 lower-case letters, digits and hyphens.`
      ),
      ...unless(isPlainLabel(label), `"${here}.label" must be 1 to 64 characters with no control character.`),
      ...unless(isIssuer(issuer), `"${here}.issuer" must be an https address, or http on a loopback host.`),
      ...unless(textOf(clientId, VISIBLE), `"${here}.clientId" must be 1 to 255 visible characters.`),
      ...unless(
        isArray(scopes) && scopes.length <= 10 && scopes.every((scope) => textOf(scope, VISIBLE)) && scopes.includes('openid'),
        `"${here}.scopes" must be 1 to 10 scopes of visible characters, "openid" among them.`
      ),
    ]
  })
  if (items.length > 0) return items
  const list = providers as readonly ForgeProvider[]
  return [
    ...unless(createSet(list.map((provider) => provider.name)).size === list.length, '"signIn" must name each provider once.'),
    ...unless(createSet(list.map((provider) => provider.issuer)).size === list.length, '"signIn" must list each issuer once.'),
  ]
}

/**
 * Checks the owners against the providers.
 *
 * @param owners - The member `owners`.
 * @param issuers - The providers' issuers, or `null` when the providers are themselves wrong, which leaves the owners' issuers unjudged.
 * @returns The lines of what is wrong.
 */
function ownerProblems(owners: unknown, issuers: readonly string[] | null): string[] {
  const items = listProblems(owners, 'owners', 0, 10, (owner, here) => {
    const shape = shapeProblems(owner, here, ['issuer', 'subject'], [])
    if (shape.length > 0) return shape
    const { issuer, subject } = owner as ForgeOwner
    return [
      ...unless(
        issuers === null || (typeof issuer === 'string' && issuers.includes(issuer)),
        `"${here}.issuer" must be the issuer of a provider of "signIn".`
      ),
      ...unless(textOf(subject, VISIBLE), `"${here}.subject" must be 1 to 255 visible characters.`),
    ]
  })
  if (items.length > 0) return items
  const list = owners as readonly ForgeOwner[]
  return unless(
    createSet(list.map((owner) => `${owner.issuer}\n${owner.subject}`)).size === list.length,
    '"owners" must name each owner once.'
  )
}

/**
 * Checks the outbound origins, the credentials and the hook secrets.
 *
 * @param settings - The settings, as an object of any members.
 * @returns The lines of what is wrong.
 */
function outboundProblems(settings: Readonly<Record<string, unknown>>): string[] {
  const outbound = settings['outbound']
  const origins = listProblems(outbound, 'outbound', 0, 20, (origin, here) =>
    unless(isOutboundOrigin(origin), `"${here}" must be an origin: https, or http on a loopback host.`)
  )
  const known = origins.length === 0 ? (outbound as readonly string[]) : []
  const credentials = listProblems(settings['credentials'], 'credentials', 0, 10, (credential, here) => {
    const shape = shapeProblems(credential, here, ['name', 'variable', 'origin', 'username'], [])
    if (shape.length > 0) return shape
    const { name, origin, username } = credential as ForgeCredential
    return [
      ...unless(
        textOf(name, SECRET_NAME),
        `"${here}.name" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.`
      ),
      ...unless(typeof origin === 'string' && known.includes(origin), `"${here}.origin" must be one of "outbound".`),
      ...unless(
        textOf(username, VISIBLE) && !(username as string).includes(':'),
        `"${here}.username" must be 1 to 255 visible characters without ":".`
      ),
    ]
  })
  const secrets = listProblems(settings['hookSecrets'], 'hookSecrets', 0, 20, (secret, here) => {
    const shape = shapeProblems(secret, here, ['name', 'variable'], ['previous'])
    return shape.length > 0
      ? shape
      : unless(
          textOf((secret as ForgeHookSecret).name, SECRET_NAME),
          `"${here}.name" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.`
        )
  })
  return [...origins, ...credentials, ...secrets, ...(credentials.length === 0 && secrets.length === 0 ? namesUnique(settings) : [])]
}

/**
 * Checks that credentials and hook secrets are each named once.
 *
 * @param settings - The settings, whose lists are known to be well formed.
 * @returns The lines of what is wrong.
 */
function namesUnique(settings: Readonly<Record<string, unknown>>): string[] {
  const credentials = settings['credentials'] as readonly ForgeCredential[]
  const secrets = settings['hookSecrets'] as readonly ForgeHookSecret[]
  return [
    ...unless(
      createSet(credentials.map((entry) => entry.name)).size === credentials.length,
      '"credentials" must name each credential once.'
    ),
    ...unless(createSet(secrets.map((entry) => entry.name)).size === secrets.length, '"hookSecrets" must name each secret once.'),
  ]
}

/**
 * Checks every environment variable the settings name: its shape, that none is named twice, and that none is one of Forge's own.
 *
 * @param settings - The settings, whose lists are known to be well formed.
 * @returns The lines of what is wrong.
 */
function variableProblems(settings: ForgeSettings): string[] {
  const named = [
    ...settings.signIn.flatMap((provider, index) =>
      provider.variable === undefined ? [] : [[`signIn[${index}].variable`, provider.variable] as const]
    ),
    ...settings.credentials.map((credential, index) => [`credentials[${index}].variable`, credential.variable] as const),
    ...settings.hookSecrets.flatMap((secret, index) => [
      [`hookSecrets[${index}].variable`, secret.variable] as const,
      ...(secret.previous === undefined ? [] : [[`hookSecrets[${index}].previous`, secret.previous] as const]),
    ]),
  ]
  const values = named.map(([, variable]) => variable)
  return [
    ...named.flatMap(([at, variable]) =>
      unless(
        textOf(variable, VARIABLE) && !ENVIRONMENT_NAMES.includes(variable),
        `"${at}" must be "FORGE_" and 1 to 64 upper-case letters, digits and underscores, and not a variable Forge reads itself.`
      )
    ),
    ...unless(createSet(values).size === values.length, 'Each variable the settings name must be named once.'),
  ]
}

/**
 * Checks the limits.
 *
 * @param limits - The member `limits`, or `undefined`.
 * @returns The lines of what is wrong.
 */
function limitProblems(limits: unknown): string[] {
  if (limits === undefined) return []
  const shape = shapeProblems(limits, 'limits', [], keys(LIMIT_RANGES))
  if (shape.length > 0) return shape
  const given = limits as Readonly<Record<string, unknown>>
  return keys(given).flatMap((name) => {
    const [min, max] = LIMIT_RANGES[name as keyof ForgeLimits]
    const value = given[name]
    return unless(
      isSafeInteger(value) && (value as number) >= min && (value as number) <= max,
      `"limits.${name}" must be an integer from ${min} to ${max}.`
    )
  })
}

/**
 * Lists the problems of an instance's settings, one line each, and refuses any member the settings do not name, at every depth: a
 * misspelt limit is a problem, never a silent default. An entry with a missing or an unknown member is reported for that alone, so
 * another reading of the mended settings may name more.
 *
 * @param settings - The settings as written: the immutable section of a configuration, of any shape.
 * @returns One line per problem; none for valid settings.
 *
 * @example A misspelt limit and a namespace the probes answer
 * ```typescript
 * settingsProblems({ ...settings, namespaces: ['healthz'], limits: { repos: 10 } })
 * // => ['"namespaces[0]" must be ...', '"limits.repos" is not a setting.']
 * ```
 */
export function settingsProblems(settings: unknown): string[] {
  const shape = shapeProblems(
    settings,
    'settings',
    ['schema', 'site', 'owners', 'namespaces', 'signIn', 'outbound', 'credentials', 'hookSecrets'],
    ['tenant', 'tokenPrefix', 'limits']
  )
  if (shape.some((line) => line === '"settings" must be an object.')) return shape
  const given = settings as Readonly<Record<string, unknown>>
  const providers = providerProblems(given['signIn'])
  const outbound = outboundProblems(given)
  const namespaces = given['namespaces']
  const namespaceLines = listProblems(namespaces, 'namespaces', 1, 20, (namespace, here) =>
    unless(
      textOf(namespace, NAMESPACE) && !PROBE_PATHS.includes(namespace as string),
      `"${here}" must be a lower-case letter or digit, then up to 38 lower-case letters, digits and hyphens, and not "healthz" or "readyz".`
    )
  )
  return [
    ...shape,
    ...unless(given['schema'] === 1, '"schema" must be 1.'),
    ...siteProblems(given['site']),
    ...unless(
      given['tenant'] === undefined || textOf(given['tenant'], TENANT),
      '"tenant" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.'
    ),
    ...providers,
    ...ownerProblems(
      given['owners'],
      providers.length === 0 ? (given['signIn'] as readonly ForgeProvider[]).map((provider) => provider.issuer) : null
    ),
    ...namespaceLines,
    ...(namespaceLines.length === 0
      ? unless(
          createSet(namespaces as readonly string[]).size === (namespaces as readonly string[]).length,
          '"namespaces" must name each namespace once.'
        )
      : []),
    ...outbound,
    ...(providers.length === 0 && outbound.length === 0 ? variableProblems(settings as ForgeSettings) : []),
    ...unless(
      given['tokenPrefix'] === undefined || textOf(given['tokenPrefix'], TOKEN_PREFIX),
      '"tokenPrefix" must be a lower-case letter, 1 to 14 lower-case letters and digits, then "_".'
    ),
    ...limitProblems(given['limits']),
  ]
}
