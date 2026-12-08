import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Paced } from '../upstream/paced'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { writeDocument } from '../state/documents'
import { jsonOf, UpstreamError } from '../upstream/paced'

/** The collection a package's facts are kept in, one document a package under its full name. */
export const FACTS = 'facts'

/**
 * What npm's manifest of a package's newest version says, as the badges draw it. A value that is not text is kept as empty text, which
 * every badge refuses and draws as `invalid`.
 */
export type FactsDocument = {
  /** The version `latest` names. */
  readonly version: string
  /** The manifest's `license`. */
  readonly license: string
  /** The manifest's `engines.node`. */
  readonly node: string
  /** The manifest's `sideEffects`: `false` where it declares none, `true` for anything else. */
  readonly sideEffects: boolean
  /** When npm says each version was published, by version, as ISO timestamps. */
  readonly published: Readonly<Record<string, string>>
  /** When the facts were last read from npm, as an ISO timestamp. */
  readonly checkedAt: string
}

/** What one turn of the facts schedule did. */
export interface FactsTurn {
  /** How many packages' facts changed. */
  readonly changed: number
  /** How many packages npm does not know yet. */
  readonly unknown: number
  /** The packages whose facts could not be read, each with why; their held facts stand. */
  readonly failed: readonly UpstreamError[]
}

/** What a turn reads with and keeps its facts in. */
export interface FactsOptions {
  /** The tracked packages, in order. */
  readonly packages: readonly string[]
  /** npm's registry. */
  readonly registry: string
  /** Sends the turn's requests, one at a time. */
  readonly paced: Paced
  /** Where the documents are kept. */
  readonly metadata: MetadataStore
  /** The facts held, by package; replaced as each package's are written. */
  readonly held: Map<string, FactsDocument>
  /** The time of the turn, in milliseconds since the epoch. */
  readonly now: number
}

// note: npm's time of a version: an ISO timestamp in UTC, its fraction of a second optional
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const ISO_TIME_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/**
 * Tells whether a value is an object JSON holds as one.
 *
 * @param value - Any value.
 * @returns Whether it is a record.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Reads a member that is text, keeping any other value as empty text.
 *
 * @param value - The member as npm wrote it.
 * @returns The text, or empty text.
 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Asks npm for a document of a package and reads its JSON.
 *
 * @param options - The registry and the sender.
 * @param name - The package's full name.
 * @param path - What follows the package in the address, empty for its whole packument.
 * @returns The document, or null where npm does not know the package.
 * @throws {UpstreamError} `unavailable` for any other status, `malformed` for a body that is no JSON object.
 */
async function askNpm(options: FactsOptions, name: string, path: string): Promise<Readonly<Record<string, unknown>> | null> {
  const what = `npm's ${name}${path}`
  const response = await options.paced.request(`${options.registry}/${name.replaceAll('/', '%2F')}${path}`, { Accept: 'application/json' })
  if (response.status === 404) return null
  if (response.status !== 200) throw new UpstreamError('unavailable', `${what} answered ${response.status}`)
  const body = await jsonOf(response, what)
  if (!isRecord(body)) throw new UpstreamError('malformed', `${what} is no JSON object`)
  return body
}

/**
 * Reads the times npm says each version of a package was published.
 *
 * @param packument - The package's whole document.
 * @returns The ISO timestamp of each version, those of another shape left out.
 */
function publishedTimes(packument: Readonly<Record<string, unknown>> | null): Record<string, string> {
  const time = packument?.['time']
  if (!isRecord(time)) return {}
  return fromEntries(
    entries(time).filter(
      ([version, at]) =>
        version !== 'created' && version !== 'modified' && typeof at === 'string' && (ISO_TIME_MS.test(at) || ISO_TIME.test(at))
    )
  ) as Record<string, string>
}

/**
 * The text two facts compare by: every member but when they were read.
 *
 * @param facts - A package's facts.
 * @returns Their JSON text without `checkedAt`.
 */
function factsText(facts: FactsDocument | undefined): string {
  return facts === undefined ? '' : stringify({ ...facts, checkedAt: '' })
}

/**
 * Reads one package's facts: its newest manifest, and its whole document when the newest version's publication time is not held yet.
 *
 * @param options - The registry, the sender and what is held.
 * @param name - The package's full name.
 * @returns The facts, or null where npm does not know the package.
 */
async function readFacts(options: FactsOptions, name: string): Promise<FactsDocument | null> {
  const latest = await askNpm(options, name, '/latest')
  if (latest === null) return null
  const version = textOf(latest['version'])
  const engines = latest['engines']
  const known = options.held.get(name)?.published ?? {}
  // why: the whole document is large, so it is asked for once for each version npm publishes
  const published = known[version] === undefined ? publishedTimes(await askNpm(options, name, '')) : known
  return {
    version,
    license: textOf(latest['license']),
    node: textOf(isRecord(engines) ? engines['node'] : undefined),
    sideEffects: latest['sideEffects'] !== false,
    published,
    checkedAt: createDate(options.now).toISOString(),
  }
}

/**
 * Reads every tracked package's facts from npm, one request at a time, and writes each package's document. A package npm does not know
 * keeps no facts and is drawn as pending; one whose request fails keeps the facts held, and the turn goes on to the next.
 *
 * @param options - See {@link FactsOptions}.
 * @returns What the turn did.
 *
 * @example One hourly turn
 * ```typescript
 * declare const options: FactsOptions
 *
 * const turn = await refreshFacts(options)
 * turn.changed // => 1, the day a package releases
 * ```
 */
export async function refreshFacts(options: FactsOptions): Promise<FactsTurn> {
  let changed = 0
  let unknown = 0
  const failed: UpstreamError[] = []
  for (const name of options.packages) {
    let facts: FactsDocument | null
    try {
      facts = await readFacts(options, name)
    } catch (error) {
      // why: a wait a stop cut short is no failure of npm's, and ends the turn
      if (!(error instanceof UpstreamError)) throw error
      failed.push(error)
      continue
    }
    if (facts === null) {
      unknown += 1
      continue
    }
    if (factsText(facts) !== factsText(options.held.get(name))) changed += 1
    await writeDocument(options.metadata, FACTS, name, facts)
    options.held.set(name, facts)
  }
  return { changed, unknown, failed }
}
