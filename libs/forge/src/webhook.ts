import type { CiRun, HostJob } from './ci-host'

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

/** What a delivery is about, as a receiver acts on it. */
export type WebhookEventType = 'ref' | 'run' | 'other'

/** The repository a delivery is about, as the host names it. */
export interface WebhookRepository {
  /** Its path on the host: `<namespace>/<name>`, or deeper on GitLab. */
  readonly path: string
  /** The address of its page, or null where the delivery holds none. */
  readonly url: string | null
}

/** What every event read from a delivery says. */
export interface WebhookEventBase {
  /** The host that sent it, as the receiver named it. */
  readonly kind: WebhookKind
  /** The host's own name for the event, from the header it names events in; null where the request has none. For logs. */
  readonly name: string | null
  /**
   * A key the same on every redelivery of this delivery: 1 to 255 of `A-Z a-z 0-9 _ -`. Two events whose bodies are the same bytes
   * may share it on a host that keys on the body. How each host's is chosen is on its page.
   */
  readonly delivery: string
}

/** A branch or a tag was created, moved or deleted. */
export interface WebhookRefEvent extends WebhookEventBase {
  /** Always `ref`. */
  readonly type: 'ref'
  /** The repository whose ref changed. */
  readonly repository: WebhookRepository
  /** The ref's full name, `refs/heads/…` or `refs/tags/…`. */
  readonly ref: string
  /** The object id before; all zeros when the ref was created. 40 or 64 lower-case hexadecimal characters. */
  readonly before: string
  /** The object id after; all zeros when the ref was deleted. The same length as `before`. */
  readonly after: string
}

/** A run of a pipeline, as a delivery reports it. */
export interface WebhookRun {
  /** The host's name for the run, as text: the same as `CiRun.id` of that run on that host. */
  readonly id: string
  /** The name the host shows for the run's pipeline definition; null where it has none. */
  readonly name: string | null
  /** The address of the run's page; null where the delivery holds none. */
  readonly url: string | null
  /** The commit the run is for; null where the delivery holds none. */
  readonly commit: string | null
  /**
   * The short name of the branch or the tag the run started for, or the host's own name for what started it, as the host gives it;
   * null where it gives none. What each host puts here is on its page.
   */
  readonly refName: string | null
  /** What started the run. */
  readonly trigger: CiRun['trigger']
  /** How far the run is. */
  readonly state: HostJob['state']
  /** How it ended, by the rule of `HostJob.outcome`; null until it ended. */
  readonly outcome: HostJob['outcome']
}

/** A run changed state. */
export interface WebhookRunEvent extends WebhookEventBase {
  /** Always `run`. */
  readonly type: 'run'
  /** The repository the run belongs to. */
  readonly repository: WebhookRepository
  /** The run. */
  readonly run: WebhookRun
}

/** Any other event: verified, its body not read. */
export interface WebhookOtherEvent extends WebhookEventBase {
  /** Always `other`. */
  readonly type: 'other'
}

/** An event read from a delivery: a ref changed, a run changed state, or anything else. */
export type WebhookEvent = WebhookRefEvent | WebhookRunEvent | WebhookOtherEvent

/** A delivery verified and read. */
export interface WebhookAccepted {
  /** What the delivery reports. */
  readonly event: WebhookEvent
  /** Always null. */
  readonly problem: null
  /** Always null. */
  readonly member: null
}

/** A delivery refused, and why. */
export interface WebhookRefused {
  /** Always null. */
  readonly event: null
  /**
   * `signature`: the host's verifier refused it. `body`: no JSON object in UTF-8. `event`: the headers and the body disagree, or a
   * member the event needs is missing or of another shape.
   */
  readonly problem: 'signature' | 'body' | 'event'
  /** For `event`: a JSON Pointer to the first member that failed, in the order its host's page gives; null where none applies. Never a value. */
  readonly member: string | null
}

/** What reading a delivery answers. */
export type WebhookReading = WebhookAccepted | WebhookRefused
