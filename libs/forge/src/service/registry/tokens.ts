/* lint-disable workspace/lib-require-jsdoc-example */
import type { RegistryRecord, TokenRegistry } from '@hyperfrontend/server/identity'
import type { AuditActor, AuditLog } from '@hyperfrontend/server/store'
import type { ForgeSettings } from '../settings'
import type { RegistryCollections, TokenRecord } from './documents'
import { createHash, randomBytes } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { AUDIT } from '../audit'
import { isListedIssuer, isOwner } from './access'
import { profileIdOf } from './profiles'

/** What a token may do: `read` gives `git:read`, `write` gives `git:read` and `git:write`, `admin` gives `admin` alone. */
export type TokenScope = 'read' | 'write' | 'admin'

/** The person a token is made for. */
export interface TokenMaker {
  /** Their profile id. */
  readonly profile: string
  /** Their issuer. */
  readonly issuer: string
  /** Their subject. */
  readonly subject: string
}

/** A token as it is made: the text shown once, and its record. */
export interface IssuedToken {
  /** The token itself, never stored. */
  readonly token: string
  /** Its record. */
  readonly record: TokenRecord
}

/** How tokens are made, found and revoked. */
export interface TokenService {
  /** The registry `registryToken` reads. */
  readonly registry: TokenRegistry
  /** Makes a token and audits it. */
  issue(
    maker: TokenMaker,
    name: string,
    scope: TokenScope,
    days: number,
    who: AuditActor | null,
    via: 'form' | 'api' | 'command'
  ): Promise<IssuedToken>
  /** Revokes a token by its id: one of a person's own when a profile is given, any token otherwise. Answers whether it was there. */
  revoke(tokenId: string, profile: string | null, who: AuditActor | null, via: 'form' | 'api' | 'command'): Promise<boolean>
  /** A person's live tokens. */
  liveOf(profile: string): Promise<readonly TokenRecord[]>
}

/** What the token service works with. */
export interface TokenDeps {
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** The instance's tenant. */
  readonly tenant: string
  /** The instance's settings. */
  readonly settings: ForgeSettings
  /** The prefix of every token. */
  readonly prefix: string
  /** The audit log. */
  readonly audit: AuditLog
  /** Wall time in milliseconds. */
  readonly now: () => number
}

/** What writing a token works with. */
export type TokenWriterDeps = Pick<TokenDeps, 'collections' | 'tenant' | 'prefix' | 'audit' | 'now'>

// note: A day in milliseconds, the unit a token's lifetime is asked in.
const DAY_MS = 86400000

/** The scopes each choice gives. */
export const SCOPES: Readonly<Record<TokenScope, readonly string[]>> = /*#__PURE__*/ freeze({
  read: ['git:read'],
  write: ['git:read', 'git:write'],
  admin: ['admin'],
})

/**
 * Makes a token, writes its record under its digest and under its maker, and audits it. The token itself is never stored.
 *
 * @param deps - The collections, the tenant, the prefix, the audit and the clock.
 * @param maker - The person it is made for.
 * @param name - Its name.
 * @param scopes - The scopes it carries.
 * @param days - How many days it lives.
 * @param who - Who made it, or `null` for a command.
 * @param via - How it was made.
 * @returns The token, shown once, and its record.
 */
export async function writeToken(
  deps: TokenWriterDeps,
  maker: TokenMaker,
  name: string,
  scopes: readonly string[],
  days: number,
  who: AuditActor | null,
  via: 'form' | 'api' | 'command'
): Promise<IssuedToken> {
  const { collections, tenant } = deps
  const token = `${deps.prefix}${randomBytes(32).toString('base64url')}`
  const digest = createHash('sha256').update(token).digest('hex')
  const at = deps.now()
  const record: TokenRecord = {
    schema: 1,
    id: randomBytes(16).toString('hex'),
    profile: maker.profile,
    issuer: maker.issuer,
    subject: maker.subject,
    name,
    scopes,
    createdAt: at,
    expiresAt: at + days * DAY_MS,
  }
  await collections.tokens.put(tenant, digest, record, null)
  await collections.tokenOwners.put(tenant, `${maker.profile}/${record.id}`, { schema: 1, digest }, null)
  await deps.audit.append(tenant, AUDIT.token('token.create', who, record.id, record.profile, record.scopes, record.expiresAt, via))
  return freeze({ token, record })
}

/**
 * Builds the token service of an instance.
 *
 * @param deps - The collections, the tenant, the settings, the prefix, the audit and the clock.
 * @returns The service, over the registry's collections.
 */
export function createTokenService(deps: TokenDeps): TokenService {
  const { collections, tenant, settings } = deps
  const recordsOf = async (profile: string): Promise<readonly TokenRecord[]> => {
    const records: TokenRecord[] = []
    let after: string | undefined
    do {
      const page = await collections.tokenOwners.list(tenant, {
        prefix: `${profile}/`,
        limit: 200,
        ...(after === undefined ? {} : { after }),
      })
      for (const entry of page.data) {
        const token = await collections.tokens.get(tenant, entry.value.digest)
        if (token !== null) records.push(token.value)
      }
      after = page.after
    } while (after !== undefined)
    return records
  }
  const findOwnerEntry = async (tokenId: string, profile: string | null) => {
    if (profile !== null) return collections.tokenOwners.get(tenant, `${profile}/${tokenId}`)
    let after: string | undefined
    do {
      const page = await collections.tokenOwners.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
      const entry = page.data.find((candidate) => candidate.id.endsWith(`/${tokenId}`))
      if (entry !== undefined) return entry
      after = page.after
    } while (after !== undefined)
    return null
  }
  return freeze({
    registry: freeze({
      find: async (digest: string) => {
        const record = (await collections.tokens.get(tenant, digest))?.value
        return record === undefined
          ? null
          : { id: record.id, issuer: record.issuer, subject: record.subject, scopes: record.scopes, expiresAt: record.expiresAt }
      },
      resolve: async (record: RegistryRecord) => {
        if (!isListedIssuer(settings, record.issuer)) return null
        const principal = {
          issuer: record.issuer,
          subject: record.subject,
          tenant,
          roles: [],
          credential: { kind: 'token', id: '', scopes: null, via: null },
        }
        const known =
          isOwner(settings, principal) || (await collections.profiles.get(tenant, profileIdOf(record.issuer, record.subject))) !== null
        return known ? { tenant, roles: [] } : null
      },
    }),
    issue: (maker: TokenMaker, name: string, scope: TokenScope, days: number, who: AuditActor | null, via: 'form' | 'api' | 'command') =>
      writeToken(deps, maker, name, SCOPES[scope], days, who, via),
    revoke: async (tokenId: string, profile: string | null, who: AuditActor | null, via: 'form' | 'api' | 'command') => {
      const entry = await findOwnerEntry(tokenId, profile)
      if (entry === null) return false
      const token = await collections.tokens.get(tenant, entry.value.digest)
      if (token !== null) await collections.tokens.delete(tenant, entry.value.digest, token.version)
      await collections.tokenOwners.delete(tenant, entry.id, entry.version)
      await deps.audit.append(
        tenant,
        // how: the index keeps a token under its person's profile id, a slash and its own id
        AUDIT.token(
          'token.revoke',
          who,
          tokenId,
          entry.id.slice(0, -1 - tokenId.length),
          token?.value.scopes ?? [],
          token?.value.expiresAt ?? 0,
          via
        )
      )
      return true
    },
    liveOf: async (profile: string) => (await recordsOf(profile)).filter((record) => record.expiresAt > deps.now()),
  })
}
