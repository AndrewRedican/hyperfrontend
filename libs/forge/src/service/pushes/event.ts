/* lint-disable workspace/lib-require-jsdoc-example */
import { randomUUID } from 'node:crypto'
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
