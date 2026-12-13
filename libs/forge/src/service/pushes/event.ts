/* lint-disable workspace/lib-require-jsdoc-example */
import type { HeldSecret } from '../environment'
import { createHmac, randomUUID } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Who made a change, as the push event names them: a person by profile and display name, the pull mirror, or nobody known. */
export type EventPusher = PersonPusher | MirrorPusher | UnknownPusher

/** A person who signed in and pushed. */
export interface PersonPusher {
  /** Always `person`. */
  readonly kind: 'person'
  /** Their profile id. */
  readonly profile: string
  /** Their display name, or `null`. */
  readonly name: string | null
}

/** The pull mirror that brought the change in. */
export interface MirrorPusher {
  /** Always `mirror`. */
  readonly kind: 'mirror'
  /** Always `pull`. */
  readonly name: 'pull'
}

/** A change no push recorded. */
export interface UnknownPusher {
  /** Always `unknown`. */
  readonly kind: 'unknown'
}

/** What one event is written from. */
export interface EventInput {
  /** `push` for a branch, `tag` for a tag. */
  readonly event: 'push' | 'tag'
  /** The repository's id. */
  readonly id: string
  /** Its path. */
  readonly path: string
  /** The address of its page. */
  readonly url: string
  /** The ref's full name. */
  readonly ref: string
  /** The object id before. */
  readonly before: string
  /** The object id after. */
  readonly after: string
  /** Who made the change. */
  readonly pusher: EventPusher
  /** When the change was recorded. */
  readonly at: number
}

/** An event as a delivery carries it. */
export interface WrittenEvent {
  /** The delivery's id, a version 4 UUID, the same on every attempt. */
  readonly delivery: string
  /** The body: the event's JSON text, written once and sent unchanged. */
  readonly body: string
}

/**
 * Writes the push event of one changed ref: schema 1, with exactly the members a receiver's `checkPushEvent` accepts.
 *
 * @param input - The change.
 * @returns The delivery's id and the body.
 */
export function writePushEvent(input: EventInput): WrittenEvent {
  const delivery = randomUUID()
  return freeze({
    delivery,
    body: stringify({
      schema: 1,
      event: input.event,
      delivery,
      repository: { id: input.id, path: input.path, url: input.url },
      ref: input.ref,
      before: input.before,
      after: input.after,
      pusher: input.pusher,
      at: input.at,
    }),
  })
}

// note: What each value of the signature header starts with, and what separates two: the grammar a receiver's check is written to.
const SIGNATURE_PREFIX = 'sha256='
const SIGNATURE_SEPARATOR = ', '

/**
 * Signs a delivery's body for the header `X-Forge-Signature-256`: one value per secret, each `sha256=` and the HMAC-SHA256 of the exact
 * bytes of the body, keyed by the UTF-8 bytes of the secret, in lower-case hexadecimal, separated by a comma and a space. A hook's own
 * secret gives one value, the shape receivers of GitHub's webhooks already verify; its previous value, while a rotation lasts, a second.
 * A secret is revealed only to key its digest, and nothing of it is in what is answered.
 *
 * @param body - The event's JSON text, exactly as it is sent.
 * @param secrets - The secrets to sign under, the hook's own first.
 * @returns The header's value.
 *
 * @example The header of a delivery while its hook's secret is being rotated
 * ```typescript
 * const signature = signPushEvent(job.body, [held['FORGE_HOOK_CI'], held['FORGE_HOOK_CI_BEFORE']])
 * // 'sha256=<64 hex>, sha256=<64 hex>'
 * ```
 */
export function signPushEvent(body: string, secrets: readonly HeldSecret[]): string {
  return secrets
    .map((secret) => `${SIGNATURE_PREFIX}${createHmac('sha256', secret.reveal()).update(body, 'utf8').digest('hex')}`)
    .join(SIGNATURE_SEPARATOR)
}
