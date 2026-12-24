import type { ForgeOptions } from '../runtime'
import type { ForgeOwner, ForgeSettings } from '../settings'
import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { SYSTEM_CLOCK } from '../clock'
import { dataLayout, isRestoring, readInstanceMark } from '../data-dir'
import { bindInstance } from '../instance'
import { openDefaultStores, unheard } from '../open-stores'
import { registryCollections } from '../registry/documents'
import { profileIdOf } from '../registry/profiles'
import { writeToken } from '../registry/tokens'
import { limitsOf, tenantOf, tokenPrefixOf } from '../settings'
import { settingsProblems } from '../settings-problems'
import { isPlainLabel } from '../text'

/** A scope a token carries: `git:read` for clone and fetch, `git:write` for push and for clone and fetch too, `admin` for the owner's API and nothing over Git. */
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
  /** Opens the stores of an instance that runs on stores of its own, as `ForgeOptions.openStores`: without it the command looks for SQLite in the data directory, which such an instance does not have, and refuses. */
  readonly openStores?: ForgeOptions['openStores']
}

// note: The scopes a token may carry, in the order a record lists them.
const SCOPE_ORDER: readonly OwnerTokenScope[] = /*#__PURE__*/ freeze(['git:read', 'git:write', 'admin'])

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
 * nothing new. It opens the stores, checks that they hold the instance the data directory belongs to, writes the token's record, audits
 * `token.create` with `via: command`, no actor and the owner's profile id, and closes the stores; SQLite takes a second process on one
 * file, so it runs beside a live service, which accepts the token at once. An owner needs no profile for it: the token works before that
 * owner has ever signed in. It does not count the owner's tokens: `limits.tokens` bounds what a person makes through the pages, and a
 * way back in must not be refused for tokens that were lost. The default stores need Node.js 24.
 *
 * @param options - The data directory, the settings, the owner, the scopes, the days, the name, and how the stores are opened when they are not SQLite in the data directory.
 * @returns The token, which is stored nowhere: only its SHA-256 is.
 * @throws {TypeError} When the settings are not valid, with every problem.
 * @throws {Error} One sentence that says what was refused: settings without an owner, an owner the settings do not list, scopes, days or a name out of range, a data directory that holds no instance, no database, an unfinished restore or an instance of another tenant, or stores of another instance.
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
  const layout = dataLayout(root)
  if (isRestoring(layout)) {
    throw createError(
      'the data directory holds a restore that has not finished: if none is running, restore the set again, into an empty directory'
    )
  }
  // why: a mistyped directory would get a database of its own, and a token that works on no instance
  const mark = readInstanceMark(layout)
  if (mark === null) {
    throw createError('the data directory holds no instance: name the directory an instance runs on, or one a backup was restored into')
  }
  if (mark.tenant !== tenantOf(settings)) throw createError(`the data directory holds the instance of another tenant, ${mark.tenant}`)
  if (options.openStores === undefined && statSync(join(root, 'forge.db'), { throwIfNoEntry: false }) === undefined) {
    throw createError('the data directory holds no forge.db: an instance that runs on stores of its own is opened with openStores')
  }
  const stores = options.openStores?.(root, unheard) ?? openDefaultStores(root, unheard)
  const maker = { profile: profileIdOf(owner.issuer, owner.subject), issuer: owner.issuer, subject: owner.subject }
  const deps = {
    collections: registryCollections(stores.metadata),
    tenant: tenantOf(settings),
    prefix: tokenPrefixOf(settings),
    audit: stores.audit,
    now: SYSTEM_CLOCK.now,
  }
  // why: the directory has its mark, so the binding writes nothing here: it refuses stores that hold no instance or another one
  return bindInstance(layout, stores.metadata, tenantOf(settings))
    .then(() => writeToken(deps, maker, options.name, scopes, options.days, null, 'command'))
    .then((issued) => issued.token)
    .finally(() => stores.close())
}
