import type { HeldSecret } from '../environment'
import type { ConfigPair } from '../git/env'
import type { GitResult } from '../git/run'
import type { MirrorSetting } from '../registry/documents'
import type { ForgeRuntime } from '../runtime'
import { ceil, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { hookUrlProblem } from '../hooks/url'
import { parsedUrl } from '../text'

/**
 * What keeps a mirror from being reached as the settings stand: `invalid` for no URL Forge hands to Git, `url-not-allowed` for an origin
 * the settings do not list, `credential-missing` for a credential the settings or the environment no longer hold, and `credential-origin`
 * for a credential of another origin than the URL's.
 */
export type MirrorProblem = 'invalid' | 'url-not-allowed' | 'credential-missing' | 'credential-origin'

/** A mirror's remote as a Git call reaches it. */
export interface MirrorRemote {
  /** The remote's URL, an argument of the call. */
  readonly url: string
  /** The configuration pairs of the call: the credential's header for its one origin, no redirect followed, and the bound on a stalled transfer. */
  readonly pairs: readonly ConfigPair[]
  /** Every text that must never be recorded: the credential's secret and the header's value. */
  readonly secrets: readonly string[]
}

/** What a mirror's remote is read from. */
export type MirrorRuntime = Pick<ForgeRuntime, 'settings' | 'values'>

/** The least a turn that mirrors may run, in milliseconds, whatever the bound of a background call. */
export const MIRROR_TURN_FLOOR_MS = 900000

/** The background calls a turn that mirrors is given time for. */
export const MIRROR_CALLS_A_TURN = 3

/** How much longer than its turn a push mirror's job is leased, in milliseconds, so a job is never handed on while its turn still runs. */
export const MIRROR_LEASE_MARGIN_MS = 60000

/** The most characters of Git's standard error a failure keeps. */
export const MIRROR_ERROR_CHARACTERS = 1000

// note: A code as a failure names itself: lower-case words joined by hyphens, which holds nothing of a URL, a header or a secret.
const CODE = /^[a-z][a-z0-9-]{0,63}$/

/**
 * Computes the longest a turn that mirrors may run: the longer of its own floor of 900 s and three background Git calls, so an instance
 * that raises `FORGE_BACKGROUND_TIMEOUT` for large repositories raises its turns with it.
 *
 * @param backgroundTimeoutMs - The bound of one background Git call, in milliseconds: the instance's `FORGE_BACKGROUND_TIMEOUT`.
 * @returns The turn's limit, in milliseconds.
 *
 * @example The limit at the default bound of 600 s, and at the least
 * ```typescript
 * mirrorTurnMs(600000) // 1800000
 * mirrorTurnMs(60000) // 900000
 * ```
 */
export function mirrorTurnMs(backgroundTimeoutMs: number): number {
  return max(MIRROR_TURN_FLOOR_MS, MIRROR_CALLS_A_TURN * backgroundTimeoutMs)
}

/**
 * Computes how long a push mirror's job is leased: a minute longer than its turn may run.
 *
 * @param backgroundTimeoutMs - The bound of one background Git call, in milliseconds.
 * @returns The lease, in milliseconds.
 *
 * @example The lease at the default bound of 600 s
 * ```typescript
 * mirrorLeaseMs(600000) // 1860000
 * ```
 */
export function mirrorLeaseMs(backgroundTimeoutMs: number): number {
  return mirrorTurnMs(backgroundTimeoutMs) + MIRROR_LEASE_MARGIN_MS
}

/**
 * Judges a mirror's URL: what a hook's URL must be, an absolute URL of at most 2,048 characters with no user or password whose origin the
 * settings list as outbound, and written exactly as a URL parser writes it back. Git reads the URL by its own rules, and the two readings
 * agree only on that form: `https:host/path` is an `https:` URL to a parser and an SSH address to Git.
 *
 * @param url - The URL as the request or the repository's record holds it.
 * @param outbound - The origins the settings allow Forge to contact.
 * @returns `null` for a URL Forge may hand to Git, else what is wrong with it.
 *
 * @example A URL in its written form, and one a parser would rewrite
 * ```typescript
 * mirrorUrlProblem('https://git.acme.example/acme/widgets.git', ['https://git.acme.example']) // null
 * mirrorUrlProblem('https:git.acme.example/acme/widgets.git', ['https://git.acme.example']) // 'invalid'
 * mirrorUrlProblem('https://elsewhere.example/acme/widgets.git', ['https://git.acme.example']) // 'url-not-allowed'
 * ```
 */
export function mirrorUrlProblem(url: unknown, outbound: readonly string[]): 'invalid' | 'url-not-allowed' | null {
  const problem = hookUrlProblem(url, outbound)
  if (problem !== null) return problem
  return (parsedUrl(url) as URL).href === url ? null : 'invalid'
}

/**
 * Resolves a mirror against the settings and the environment as they stand now, which may have changed since an owner set it: its URL
 * judged again, its credential found by name and held to its one origin. The credential reaches Git only as a configuration pair,
 * `http.<origin>/.extraHeader`, so it is sent to that origin alone and never appears on a command line. Every call follows no redirect,
 * which would lead to an origin the settings do not list, and gives up a transfer that moved nothing for as long as the call may take, so
 * a helper process Git started for the transfer never outlives a remote that fell silent.
 *
 * @param runtime - The instance's settings and the values of its environment.
 * @param mirror - The mirror as the repository's record holds it.
 * @returns The remote with the pairs of its calls, or what keeps it from being reached.
 *
 * @example A mirror with a credential of its origin
 * ```typescript
 * const remote = mirrorRemote(runtime, { direction: 'push', url: 'https://git.acme.example/acme/widgets.git', credential: 'acme' })
 * if (typeof remote !== 'string') await git.run({ args: ['ls-remote', remote.url], repository: id, outbound: true, pairs: remote.pairs, timeoutMs, capBytes })
 * ```
 */
export function mirrorRemote(runtime: MirrorRuntime, mirror: Pick<MirrorSetting, 'url' | 'credential'>): MirrorRemote | MirrorProblem {
  const { settings, values } = runtime
  const problem = mirrorUrlProblem(mirror.url, settings.outbound)
  if (problem !== null) return problem
  const bounds: readonly ConfigPair[] = [
    ['http.followRedirects', 'false'],
    ['http.lowSpeedLimit', '1'],
    ['http.lowSpeedTime', `${ceil(values.time.FORGE_BACKGROUND_TIMEOUT / 1000)}`],
  ]
  if (mirror.credential === null) return freeze({ url: mirror.url, pairs: bounds, secrets: [] })
  const credential = settings.credentials.find((entry) => entry.name === mirror.credential)
  // why: the environment declares every variable the settings name, so each reads as a held secret or as null, never as nothing at all
  const held = credential === undefined ? null : ((values.held as Readonly<Record<string, HeldSecret | null>>)[credential.variable] ?? null)
  if (credential === undefined || held === null) return 'credential-missing'
  if (credential.origin !== (parsedUrl(mirror.url) as URL).origin) return 'credential-origin'
  const basic = Buffer.from(`${credential.username}:${held.reveal()}`, 'utf8').toString('base64')
  const header: ConfigPair = [`http.${credential.origin}/.extraHeader`, `Authorization: Basic ${basic}`]
  return freeze({ url: mirror.url, pairs: [header, ...bounds], secrets: [held.reveal(), basic] })
}

// note: Controls, format characters, line and paragraph separators, default-ignorable code points, and lone surrogates (`Cs` under `u`).
const UNSHOWN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Cs}]/gu

/**
 * Writes what a failed Git call leaves in a mirror's state: its exit code and the end of its standard error, at most 1,000 characters.
 * Every text that must stay secret is replaced first; then every control, format, invisible and separator character, and every lone
 * surrogate, is replaced by a space, never removed, so no secret can come together across it; runs of spaces become one. A low surrogate
 * the cut leaves at the start goes. Git prints no header, but a remote may answer a refusal with any text, a request's own header included.
 *
 * @param result - What the call resolved to.
 * @param secrets - Every text that must never be recorded.
 * @returns One line: how the call ended, then the end of what it said.
 *
 * @example A fetch a remote refused
 * ```typescript
 * failureText({ code: 128, stdout: Buffer.alloc(0), truncated: false, stderr: "fatal: repository 'https://git.acme.example/none/' not found\n" }, [])
 * // "exit 128: fatal: repository 'https://git.acme.example/none/' not found"
 * ```
 */
export function failureText(result: Pick<GitResult, 'code' | 'stderr'>, secrets: readonly string[]): string {
  const hidden = secrets.reduce((text, secret) => text.split(secret).join('[credential]'), result.stderr)
  const cut = hidden.replace(UNSHOWN, ' ').replace(/ {2,}/g, ' ').trim().slice(-MIRROR_ERROR_CHARACTERS)
  const first = cut.charCodeAt(0)
  // why: the cut can part a surrogate pair, whose low half alone would be a lone surrogate at the start
  const said = (first >= 0xdc00 && first <= 0xdfff ? cut.slice(1) : cut).trim()
  return `${result.code === null ? 'ended by a signal' : `exit ${result.code}`}${said === '' ? '' : `: ${said}`}`
}

/**
 * Names what was thrown while a mirror ran, for its state: the error's own message when it is a code, such as `git-timed-out`, and
 * `mirror-failed` for anything else, so that no message of unknown content is ever recorded.
 *
 * @param error - Anything thrown.
 * @returns A code.
 *
 * @example A call past its bound, and an error of unknown content
 * ```typescript
 * failureCode(new Error('git-timed-out')) // 'git-timed-out'
 * failureCode(new Error('connect ECONNREFUSED 10.0.0.7:5432')) // 'mirror-failed'
 * ```
 */
export function failureCode(error: unknown): string {
  return error instanceof Error && CODE.test(error.message) ? error.message : 'mirror-failed'
}
