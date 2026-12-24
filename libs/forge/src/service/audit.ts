/* lint-disable workspace/lib-require-jsdoc-example */
import type { Principal } from '@hyperfrontend/server/identity'
import type { AuditActor, AuditDetail, AuditEntry } from '@hyperfrontend/server/store'
import { createHash } from 'node:crypto'
import { entries, freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { actor } from '@hyperfrontend/server/identity'
import { parsedUrl } from './text'

/** A detail value as a builder is handed it: `null` and `undefined` are left out. */
type LooseValue = string | number | boolean | null | undefined

/** The changes of refs a record counts. */
export interface RefChanges {
  /** Refs created. */
  readonly created: number
  /** Refs updated. */
  readonly updated: number
  /** Refs deleted. */
  readonly deleted: number
  /** The changed refs' names. */
  readonly refs: readonly string[]
  /** Whether the record overflowed or the list was cut before it was joined. */
  readonly truncated: boolean
  /** Events not enqueued because their body passed 8,192 bytes. */
  readonly oversize: number
}

/** The object a pack check refused: its place in the pack, its declared size and which size it was. */
export interface RefusedObject {
  /** Its place in the pack, from 0. */
  readonly index: number
  /** The size that passed the bound. */
  readonly size: number
  /** Whether the size was the object's, its delta's base or its delta's result. */
  readonly part: 'object' | 'delta-base' | 'delta-result'
}

// note: The longest text a detail value may hold, the kernel's rule of an audit entry.
const MOST = 256

/**
 * Cuts a text to the detail bound.
 *
 * @param text - Any text.
 * @returns The text, at most 256 characters.
 */
function cut(text: string): string {
  return text.length > MOST ? text.slice(0, MOST) : text
}

/**
 * Builds a detail with no member that has no value.
 *
 * @param values - The members, some perhaps `null` or `undefined`.
 * @returns The detail, frozen.
 */
function detailOf(values: Readonly<Record<string, LooseValue>>): AuditDetail {
  return freeze(
    fromEntries(
      entries(values).filter((entry): entry is [string, string | number | boolean] => entry[1] !== null && entry[1] !== undefined)
    )
  )
}

/**
 * Builds a record.
 *
 * @param action - What happened.
 * @param who - The actor, or `null`.
 * @param target - What it happened to.
 * @param values - The detail's members.
 * @returns The entry to append.
 */
function entryOf(action: string, who: AuditActor | null, target: string, values: Readonly<Record<string, LooseValue>>): AuditEntry {
  return freeze({ action, actor: who, target, detail: detailOf(values) })
}

/**
 * Describes a URL without keeping it: its origin, cut at 256 characters, and the first 16 hexadecimal characters of the SHA-256 of the
 * whole, which the record of a hook or a mirror can be checked against.
 *
 * @param url - The URL of a hook or a mirror.
 * @returns The two members, and `truncated` when the origin was cut.
 */
export function urlFacts(url: string): Readonly<Record<string, LooseValue>> {
  const origin = parsedUrl(url)?.origin ?? ''
  return {
    'url-origin': cut(origin),
    'url-digest': createHash('sha256').update(url).digest('hex').slice(0, 16),
    truncated: origin.length > MOST ? true : undefined,
  }
}

/**
 * Builds the actor of a principal.
 *
 * @param principal - The caller.
 * @returns The actor the kernel's audit takes.
 */
export function actorOf(principal: Principal): AuditActor {
  return actor(principal)
}

/**
 * Builds the detail of a change of refs: counts, the names joined by commas and cut to 256 characters, `truncated` when cut or overflowed.
 *
 * @param path - The repository's path.
 * @param changes - The changes, or `null` for a record that overflowed, which carries no counts.
 * @returns The detail's members.
 */
function changesOf(path: string, changes: RefChanges | null): Readonly<Record<string, LooseValue>> {
  if (changes === null) return { path, truncated: true }
  const refs = changes.refs.join(',')
  return {
    path,
    created: changes.created,
    updated: changes.updated,
    deleted: changes.deleted,
    refs: cut(refs),
    truncated: changes.truncated || refs.length > MOST ? true : undefined,
    oversize: changes.oversize > 0 ? changes.oversize : undefined,
  }
}

/** Every record Forge appends, each held to the kernel's rule of an audit entry. */
export const AUDIT = /*#__PURE__*/ freeze({
  /**
   * A push that changed refs.
   *
   * @param pusher - The pusher's actor, or `null` for nobody identified.
   * @param id - The repository's id, the record's target.
   * @param path - The repository's path.
   * @param changes - What changed, or `null` for a record past the bound.
   * @returns The entry.
   */
  push: (pusher: AuditActor | null, id: string, path: string, changes: RefChanges | null): AuditEntry =>
    entryOf('push', pusher, id, changesOf(path, changes)),
  /**
   * A push the pack check refused.
   *
   * @param pusher - The pusher's actor, or `null`.
   * @param id - The repository's id.
   * @param path - The repository's path.
   * @param reason - `object-too-large` or `pack-malformed`.
   * @param limit - The bound on every object.
   * @param object - The object refused, or `null` for a malformed pack.
   * @returns The entry.
   */
  pushRefused: (
    pusher: AuditActor | null,
    id: string,
    path: string,
    reason: 'object-too-large' | 'pack-malformed',
    limit: number,
    object: RefusedObject | null
  ): AuditEntry =>
    entryOf('push.refused', pusher, id, { path, reason, limit, object: object?.index, size: object?.size, part: object?.part }),
  /**
   * Changes found that no push recorded.
   *
   * @param id - The repository's id.
   * @param path - The repository's path.
   * @param changes - What changed, or `null` past the bound.
   * @returns The entry, of no actor.
   */
  reconciled: (id: string, path: string, changes: RefChanges | null): AuditEntry =>
    entryOf('refs.reconciled', null, id, changesOf(path, changes)),
  /**
   * A pull mirror's fetch.
   *
   * @param id - The repository's id.
   * @param path - The repository's path.
   * @param changes - What changed, or `null` past the bound.
   * @returns The entry, of no actor.
   */
  mirrorPull: (id: string, path: string, changes: RefChanges | null): AuditEntry =>
    entryOf('mirror.pull', null, id, changesOf(path, changes)),
  /**
   * A push mirror's run.
   *
   * @param id - The repository's id.
   * @param updated - Refs pushed.
   * @param diverged - Refs left diverged.
   * @param extra - Refs the remote has and Forge never had.
   * @returns The entry, of no actor.
   */
  mirrorPush: (id: string, updated: number, diverged: number, extra: number): AuditEntry =>
    entryOf('mirror.push', null, id, { updated, diverged, extra }),
  /**
   * A token made, revoked, or pruned by maintenance once it had expired.
   *
   * @param action - `token.create`, `token.revoke` or `token.prune`.
   * @param who - The person, or `null` for the command and maintenance.
   * @param tokenId - The token's id, never the token.
   * @param profile - The profile id of the person whose token it is: all that says so in a record of the command, which has no actor.
   * @param scopes - What it may do.
   * @param expiresAt - When it stops working.
   * @param via - The form, the API, the command or maintenance.
   * @param name - The token's name, written only for a pruned token, whose record goes with it; cut at 256 characters.
   * @returns The entry.
   */
  token: (
    action: 'token.create' | 'token.revoke' | 'token.prune',
    who: AuditActor | null,
    tokenId: string,
    profile: string,
    scopes: readonly string[],
    expiresAt: number,
    via: 'form' | 'api' | 'command' | 'maintenance',
    name?: string
  ): AuditEntry =>
    entryOf(action, who, tokenId, {
      profile,
      name: name === undefined ? undefined : cut(name),
      scopes: scopes.join(' '),
      'expires-at': expiresAt,
      via,
    }),
  /**
   * A profile deleted, by an owner through the API or by its person through the form. Its name and email are not written.
   *
   * @param action - `profile.delete`.
   * @param who - Who deleted it.
   * @param profile - The profile id, the record's target.
   * @param issuer - The person's issuer.
   * @param subject - The person's subject at it.
   * @param via - The API or the form.
   * @returns The entry.
   */
  profile: (action: 'profile.delete', who: AuditActor, profile: string, issuer: string, subject: string, via: 'api' | 'form'): AuditEntry =>
    entryOf(action, who, profile, { issuer: cut(issuer), subject: cut(subject), via }),
  /**
   * A repository created, changed or deleted.
   *
   * @param action - `repository.create`, `repository.update` or `repository.delete`.
   * @param who - The owner who acted.
   * @param id - The repository's immutable id, the record's target.
   * @param path - The repository's path at the time.
   * @param changed - The names of the members a change changed; none for the others.
   * @returns The entry.
   */
  repository: (
    action: 'repository.create' | 'repository.update' | 'repository.delete',
    who: AuditActor,
    id: string,
    path: string,
    changed: readonly string[]
  ): AuditEntry => entryOf(action, who, id, { path, changed: changed.length > 0 ? changed.join(',') : undefined }),
  /**
   * A collaborator put or removed.
   *
   * @param action - `collaborator.put` or `collaborator.delete`.
   * @param who - The owner who acted.
   * @param id - The repository's id.
   * @param profile - The collaborator's profile id.
   * @param access - What they may do now, or `null` once removed.
   * @returns The entry.
   */
  collaborator: (
    action: 'collaborator.put' | 'collaborator.delete',
    who: AuditActor,
    id: string,
    profile: string,
    access: string | null
  ): AuditEntry => entryOf(action, who, id, { profile, access }),
  /**
   * A hook made or removed.
   *
   * @param action - `hook.create` or `hook.delete`.
   * @param who - The owner who acted.
   * @param id - The repository's id.
   * @param hook - The hook's id.
   * @param url - The hook's URL, recorded by its origin and a digest.
   * @returns The entry.
   */
  hook: (action: 'hook.create' | 'hook.delete', who: AuditActor, id: string, hook: string, url: string): AuditEntry =>
    entryOf(action, who, id, { hook, ...urlFacts(url) }),
  /**
   * A delivery given up after its last attempt.
   *
   * @param id - The repository's id.
   * @param hook - The hook's id.
   * @param delivery - The delivery's id.
   * @returns The entry, of no actor.
   */
  hookDead: (id: string, hook: string, delivery: string): AuditEntry => entryOf('hook.dead', null, id, { hook, delivery }),
  /**
   * A mirror set or removed.
   *
   * @param action - `mirror.put` or `mirror.delete`.
   * @param who - The owner who acted.
   * @param id - The repository's id.
   * @param direction - `pull` or `push`.
   * @param url - The remote's URL, recorded by its origin and a digest.
   * @returns The entry.
   */
  mirror: (action: 'mirror.put' | 'mirror.delete', who: AuditActor, id: string, direction: string, url: string): AuditEntry =>
    entryOf(action, who, id, { direction, ...urlFacts(url) }),
  /**
   * A backup set written.
   *
   * @param setId - The set's id, the record's target.
   * @param repositories - The repositories in it.
   * @param bytes - Its size.
   * @param manifest - The SHA-256 of its manifest.
   * @returns The entry, of no actor.
   */
  backup: (setId: string, repositories: number, bytes: number, manifest: string): AuditEntry =>
    entryOf('backup', null, setId, { repositories, bytes, manifest }),
  /**
   * A sign-in, whose actor the record writes itself: no credential exists yet when the admit function sees it.
   *
   * @param issuer - The provider's issuer.
   * @param subject - The person's subject.
   * @param tenant - The instance's tenant.
   * @param provider - The provider's name, the credential's id.
   * @param profile - The profile id, the record's target.
   * @param created - Whether the sign-in made the profile.
   * @returns The entry.
   */
  signIn: (issuer: string, subject: string, tenant: string, provider: string, profile: string, created: boolean): AuditEntry =>
    entryOf('sign-in', { issuer, subject, tenant, credential: { kind: 'sign-in', id: provider } }, profile, { created, provider }),
})
