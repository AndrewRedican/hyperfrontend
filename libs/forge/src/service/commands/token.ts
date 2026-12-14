import type { ForgeOptions } from '../runtime'
import type { ForgeOwner, ForgeSettings } from '../settings'
import { resolve } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { SYSTEM_CLOCK } from '../clock'
import { dataLayout, readInstanceMark } from '../data-dir'
import { openDefaultStores, unheard } from '../open-stores'
import { registryCollections } from '../registry/documents'
import { profileIdOf } from '../registry/profiles'
import { writeToken } from '../registry/tokens'
import { limitsOf, tenantOf, tokenPrefixOf } from '../settings'
import { settingsProblems } from '../settings-problems'
import { isPlainLabel } from '../text'

/** A scope a token carries: reading over Git, writing over Git, or the owner's API. */
export type OwnerTokenScope = 'git:read' | 'git:write' | 'admin'

/** What the owner's token command is given. */
export interface OwnerTokenOptions {
  /** The data directory of the instance, where its default stores are. */
  readonly dataDir: string
  /** The settings the instance runs with. */
  readonly settings: ForgeSettings
  /** The owner the token is of: one the settings list. The first owner listed when omitted. */
  readonly owner?: ForgeOwner
  /** The scopes the token carries: one or more of the three, each once. */
  readonly scopes: readonly OwnerTokenScope[]
  /** How many days the token lives: 1 to `limits.tokenDays`. */
  readonly days: number
  /** The token's name, as the owner's token list shows it: 1 to 64 characters with no control character. */
  readonly name: string
  /** Opens the stores of an instance that runs on stores of its own, as `ForgeOptions.openStores`; SQLite in the data directory when omitted. */
  readonly openStores?: ForgeOptions['openStores']
}

// note: The scopes a token may carry, in the order a record lists them.
const SCOPE_ORDER: readonly OwnerTokenScope[] = freeze(['git:read', 'git:write', 'admin'])

/**
 * Finds the owner a token is made for.
 *
 * @param settings - The instance's settings.
 * @param asked - The owner asked for, or none for the first one listed.
 * @returns The owner as the settings list them.
 */
function ownerOf(settings: ForgeSettings, asked: ForgeOwner | undefined): ForgeOwner {
  const [first] = settings.owners
  if (first === undefined) throw createError('the settings name no owner')
  if (asked === undefined) return first
  const listed = settings.owners.find((owner) => owner.issuer === asked.issuer && owner.subject === asked.subject)
  if (listed === undefined) throw createError('that owner is not in the settings')
  return listed
}

/**
 * Checks the scopes a token is asked with.
 *
 * @param asked - What the command was given.
 * @returns The scopes, in the order a record lists them.
 */
function scopesOf(asked: unknown): readonly OwnerTokenScope[] {
  const given: readonly unknown[] = isArray(asked) ? asked : []
  const scopes = SCOPE_ORDER.filter((scope) => given.includes(scope))
  if (scopes.length === 0 || scopes.length !== given.length || createSet(given).size !== given.length) {
    throw createError('the scopes must be one or more of git:read, git:write and admin, each once')
  }
  return scopes
}

/**
 * Writes a token of an owner straight into the stores of an instance, without a sign-in: how an operator who holds the host gets a
 * credential back, and how a test gets one without a browser. Whoever can run it can already write the data directory, so it grants
 * nothing new. It opens the stores, writes the token's record, audits `token.create` with `via: command` and no actor, and closes the
 * stores; SQLite takes a second process on one file, so it runs beside a live service, which accepts the token at once. An owner needs
 * no profile for it: the token works before that owner has ever signed in. The default stores need Node.js 24.
 *
 * @param options - The data directory, the settings, the owner, the scopes, the days, the name, and how the stores are opened when they are not SQLite in the data directory.
 * @returns The token, which is stored nowhere: only its SHA-256 is.
 * @throws {TypeError} When the settings are not valid, with every problem.
 * @throws {Error} One sentence that says what was refused: settings without an owner, an owner the settings do not list, scopes, days or a name out of range, a data directory that holds no instance, or one of another tenant.
 *
 * @example A token for the owner's API, of the first owner listed
 * ```typescript
 * import { issueOwnerToken } from '@hyperfrontend/forge/service'
 *
 * const token = await issueOwnerToken({ dataDir: '/var/lib/forge', settings, scopes: ['admin'], days: 1, name: 'recovery' })
 * // 'forge_…', sent as `Authorization: Bearer forge_…`
 * ```
 */
export async function issueOwnerToken(options: OwnerTokenOptions): Promise<string> {
  const { settings } = options
  const problems = settingsProblems(settings)
  if (problems.length > 0) throw createTypeError(['Invalid Forge settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  const owner = ownerOf(settings, options.owner)
  const scopes = scopesOf(options.scopes)
  const { tokenDays } = limitsOf(settings)
  if (!isSafeInteger(options.days) || options.days < 1 || options.days > tokenDays) {
    throw createError(`the days must be a whole number from 1 to ${tokenDays}`)
  }
  if (!isPlainLabel(options.name)) throw createError('the name must be 1 to 64 characters with no control character')
  const root = resolve(options.dataDir)
  // why: a mistyped directory would get a database of its own, and a token that works on no instance
  const mark = readInstanceMark(dataLayout(root))
  if (mark === null)
    throw createError('the data directory holds no instance: start the instance on it once, or name the directory it runs on')
  if (mark.tenant !== tenantOf(settings)) throw createError(`the data directory holds the instance of another tenant, ${mark.tenant}`)
  const stores = options.openStores?.(root, unheard) ?? openDefaultStores(root, unheard)
  const maker = { profile: profileIdOf(owner.issuer, owner.subject), issuer: owner.issuer, subject: owner.subject }
  const deps = {
    collections: registryCollections(stores.metadata),
    tenant: tenantOf(settings),
    prefix: tokenPrefixOf(settings),
    audit: stores.audit,
    now: SYSTEM_CLOCK.now,
  }
  return writeToken(deps, maker, options.name, scopes, options.days, null, 'command')
    .then((issued) => issued.token)
    .finally(() => stores.close())
}
