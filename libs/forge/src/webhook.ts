/** Headers that answer one name in any case. The global `fetch`'s `Headers` is one: it joins a repeated header's values with a comma and a space. */
export interface WebhookHeaderLookup {
  /** One header's value, by its name in any case, or null where the request has none. */
  get(name: string): string | null
}

/** A request's headers: a `Headers`, or a record by name such as Node's `IncomingHttpHeaders`, whose names may be in any case. */
export type WebhookHeaders = WebhookHeaderLookup | Readonly<Record<string, string | readonly string[] | undefined>>

/** A delivery's body exactly as it arrived: its bytes, or its text, which is encoded as UTF-8 before it is checked. */
export type WebhookBody = Uint8Array | string

/** The hosts whose webhooks the package verifies. */
export type WebhookKind = 'github' | 'gitlab' | 'forgejo' | 'forge'

/** What a signature that carries its own time is held to: today, GitLab's signing token. Every other scheme ignores it. */
export interface WebhookOptions {
  /** The receiver's clock, in milliseconds since the epoch. Left out, the clock is read when the call is made. */
  readonly now?: number
  /** How far the delivery's own time may be from the clock, before or after it, in whole seconds. Left out, 300. */
  readonly toleranceSeconds?: number
}
