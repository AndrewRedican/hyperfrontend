import type { SizeFailure, SizeReport } from '@hyperfrontend/badges/size-report'
import type { Principal } from '@hyperfrontend/server/identity'
import type { AuditLog, MetadataStore } from '@hyperfrontend/server/store'
import type { ReportBlobs } from '../state/blobs'
import type { NpmFigures, SizeEntry } from './model'
import { createHash } from 'node:crypto'
import { checkSizeFailure, checkSizeReport } from '@hyperfrontend/badges/size-report'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { actor } from '@hyperfrontend/server/identity'
import { TENANT, writeDocument } from '../state/documents'
import { SIZES } from './model'

/** Asks npm for one address: the service's transport, or a turn's paced one. */
export type NpmAsk = (url: string) => Promise<Response>

/** npm's document of a version: its tarball's integrity and figures. */
export interface NpmFound {
  /** The answer's kind. */
  readonly kind: 'found'
  /** `dist.integrity`, or null where npm wrote none. */
  readonly integrity: string | null
  /** `dist.unpackedSize` and `dist.fileCount`. */
  readonly figures: NpmFigures
}

/** npm's answer where it holds no document of the version: it does not know it, or it did not answer. */
export interface NpmMissing {
  /** The answer's kind. */
  readonly kind: 'unknown' | 'unreachable'
}

/** What npm says of a version. */
export type NpmVersion = NpmFound | NpmMissing

/** What a write of a report or a failure answers. */
export interface SizeAnswer {
  /** The status. */
  readonly status: number
  /** The body, as JSON. */
  readonly body: Readonly<Record<string, unknown>>
}

/** What the size entries are kept with. */
export interface SizesOptions {
  /** Where the entries are kept. */
  readonly metadata: MetadataStore
  /** Where the reports' bytes are kept. */
  readonly blobs: ReportBlobs
  /** Where every write that changed an entry is recorded. */
  readonly audit: AuditLog
  /** Each package's entries, by version: read at boot and replaced as each is written. */
  readonly held: Map<string, Map<string, SizeEntry>>
  /** npm's registry. */
  readonly registry: string
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** The size entries of every tracked package, and every way they change. */
export interface Sizes {
  /** Stores a report a caller uploaded, then asks npm once whether it measured npm's tarball. */
  putReport(principal: Principal, name: string, version: string, bytes: Buffer, ask: NpmAsk): Promise<SizeAnswer>
  /** Records that the analyser of a format cannot measure a version npm knows. */
  putFailure(principal: Principal, name: string, version: string, bytes: Buffer, ask: NpmAsk): Promise<SizeAnswer>
  /** Asks npm whether an unverified report measured npm's tarball, and verifies or refuses it. */
  verify(name: string, version: string, ask: NpmAsk): Promise<SizeEntry | null>
}

/**
 * Reads a member of a JSON object.
 *
 * @param body - A parsed body.
 * @param member - The member's name.
 * @returns The member, or undefined where the body is no object.
 */
function memberOf(body: unknown, member: string): unknown {
  return typeof body === 'object' && body !== null && !isArray(body) ? (body as Readonly<Record<string, unknown>>)[member] : undefined
}

/**
 * Reads a figure npm wrote: a safe non-negative integer, else null.
 *
 * @param value - The member as npm wrote it.
 * @returns The figure, or null.
 */
function figureOf(value: unknown): number | null {
  return isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null
}

/**
 * Asks npm once for one version of a package.
 *
 * @param ask - Sends the request.
 * @param registry - Where npm's registry answers.
 * @param name - The package's full name.
 * @param version - Which of its versions to ask for.
 * @returns Its tarball's integrity and figures, that npm does not know it, or that npm did not answer with a document.
 *
 * @example
 * ```typescript
 * await npmVersion((url) => fetch(url), 'https://registry.npmjs.org', '@hyperfrontend/nexus', '3.0.6') // => { kind: 'found', integrity: 'sha512-...', ... }
 * ```
 */
export async function npmVersion(ask: NpmAsk, registry: string, name: string, version: string): Promise<NpmVersion> {
  try {
    const response = await ask(`${registry}/${name.replaceAll('/', '%2F')}/${version}`)
    if (response.status === 404) return { kind: 'unknown' }
    if (response.status !== 200) return { kind: 'unreachable' }
    const dist = memberOf(await response.json(), 'dist')
    const integrity = memberOf(dist, 'integrity')
    return {
      kind: 'found',
      integrity: typeof integrity === 'string' ? integrity : null,
      figures: { unpackedSize: figureOf(memberOf(dist, 'unpackedSize')), fileCount: figureOf(memberOf(dist, 'fileCount')) },
    }
  } catch {
    // why: a request that never reached npm, or an answer that is no JSON, says nothing of the version
    return { kind: 'unreachable' }
  }
}

/**
 * Answers a write.
 *
 * @param status - The HTTP status of the answer.
 * @param body - What the answer says, as JSON.
 * @returns The two together.
 */
function answer(status: number, body: Readonly<Record<string, unknown>>): SizeAnswer {
  return { status, body }
}

/**
 * Parses a body as JSON.
 *
 * @param bytes - The body as it arrived.
 * @returns The value, or undefined for a body that is no JSON.
 */
function parsed(bytes: Buffer): unknown {
  try {
    return parse(bytes.toString('utf8'))
  } catch {
    return undefined
  }
}

/**
 * Keeps the size entries: a write of a report or a failure, and a verification, each decided against what is held for the version and
 * applied one at a time, so two writes of one version never interleave. A verified report is never replaced by a report of its format; an
 * entry of a newer format is never replaced by an older one; an unverified or refused report gives way to a report of its format that
 * measured another tarball, and to a failure of its format. A replaced report's blob is removed, and every change is in the audit log.
 *
 * @param options - See {@link SizesOptions}.
 * @returns The entries' writes.
 *
 * @example
 * ```typescript
 * const sizes = createSizes({ metadata, blobs, audit, held, registry: 'https://registry.npmjs.org', now: Date.now })
 * await sizes.putReport(principal, '@hyperfrontend/nexus', '3.0.6', body, (url) => fetch(url)) // => { status: 201, body: { schema: 1, state: 'verified' } }
 * ```
 */
export function createSizes(options: SizesOptions): Sizes {
  const { metadata, blobs, audit, held } = options
  let queue: Promise<unknown> = promiseResolve()
  const serial = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const run = queue.then(work)
    queue = run.catch(() => undefined)
    return run
  }
  const entriesOf = (name: string): Map<string, SizeEntry> => {
    const found = held.get(name) ?? createMap<string, SizeEntry>()
    held.set(name, found)
    return found
  }
  const write = async (name: string, version: string, entry: SizeEntry): Promise<void> => {
    await writeDocument(metadata, SIZES, `${name}/${version}`, entry)
    entriesOf(name).set(version, entry)
  }
  const record = (principal: Principal | null, action: string, target: string, detail: Readonly<Record<string, string | number>>) =>
    audit.append(TENANT, { action, actor: principal === null ? null : actor(principal), target, detail })
  const receivedAt = (): string => createDate(options.now()).toISOString()

  const verify: Sizes['verify'] = async (name, version, ask) => {
    const before = held.get(name)?.get(version)
    if (before?.state !== 'unverified') return before ?? null
    const found = await npmVersion(ask, options.registry, name, version)
    if (found.kind !== 'found') return before
    return serial(async () => {
      const entry = held.get(name)?.get(version) as SizeEntry
      // why: a report written while npm was asked is the one to verify next
      if (entry.blob !== before.blob) return entry
      const state = found.integrity === entry.integrity ? 'verified' : 'refused'
      const next: SizeEntry = { ...entry, state, npm: found.figures }
      await write(name, version, next)
      await record(null, 'size.verify', `${name}@${version}`, { result: state, blob: entry.blob as string })
      return next
    })
  }

  return {
    putReport: async (principal, name, version, bytes, ask) => {
      const value = parsed(bytes)
      const problem = checkSizeReport(value, bytes.length)
      if (problem !== null) return answer(422, { error: problem.code, member: problem.member })
      const report = value as SizeReport
      if (report.subject.name !== name || report.subject.version !== version) {
        return answer(422, { error: 'subject-differs', member: 'subject' })
      }
      const digest = createHash('sha256').update(bytes).digest('hex')
      const stored = await serial(async () => {
        const entry = held.get(name)?.get(version)
        const format = report.measuredWith.format
        if (entry !== undefined && entry.format > format) return answer(409, { error: 'report-older' })
        if (entry !== undefined && entry.format === format && entry.state !== 'failed') {
          if (entry.blob === digest) return answer(200, { schema: 1, state: entry.state })
          const replaceable = (entry.state === 'unverified' || entry.state === 'refused') && entry.integrity !== report.subject.integrity
          if (!replaceable) return answer(409, { error: 'report-differs' })
        }
        await blobs.put(digest, bytes)
        await write(name, version, {
          format,
          state: 'unverified',
          blob: digest,
          integrity: report.subject.integrity,
          headline: report.headline,
          packed: report.subject.packed,
          unpacked: report.subject.unpacked,
          files: report.subject.files,
          npm: null,
          reason: null,
          detail: null,
          receivedAt: receivedAt(),
        })
        if (entry !== undefined && entry.blob !== null) await blobs.remove(entry.blob)
        await record(principal, 'size.report', `${name}@${version}`, {
          result: 'stored',
          format,
          blob: digest,
          replaced: entry?.blob ?? '',
        })
        return null
      })
      if (stored !== null) return stored
      const verified = (await verify(name, version, ask)) as SizeEntry
      return answer(201, { schema: 1, state: verified.state })
    },
    putFailure: async (principal, name, version, bytes, ask) => {
      const value = parsed(bytes)
      const problem = checkSizeFailure(value)
      if (problem !== null) return answer(422, { error: problem.code, member: problem.member })
      const failure = value as SizeFailure
      const found = await npmVersion(ask, options.registry, name, version)
      if (found.kind === 'unknown') return answer(409, { error: 'version-unknown' })
      if (found.kind === 'unreachable') return answer(503, { error: 'npm-unreachable' })
      return serial(async () => {
        const entry = held.get(name)?.get(version)
        if (entry !== undefined && entry.format > failure.format) return answer(409, { error: 'report-older' })
        if (entry?.format === failure.format && entry.state === 'verified') return answer(409, { error: 'report-verified' })
        const same = entry?.format === failure.format && entry.reason === failure.reason && entry.detail === failure.detail
        if (same) return answer(200, { schema: 1, state: 'failed' })
        await write(name, version, {
          format: failure.format,
          state: 'failed',
          blob: null,
          integrity: null,
          headline: null,
          packed: null,
          unpacked: null,
          files: null,
          npm: null,
          reason: failure.reason,
          detail: failure.detail,
          receivedAt: receivedAt(),
        })
        if (entry !== undefined && entry.blob !== null) await blobs.remove(entry.blob)
        await record(principal, 'size.failure', `${name}@${version}`, {
          result: 'stored',
          format: failure.format,
          reason: failure.reason,
          replaced: entry?.blob ?? '',
        })
        return answer(201, { schema: 1, state: 'failed' })
      })
    },
    verify,
  }
}
