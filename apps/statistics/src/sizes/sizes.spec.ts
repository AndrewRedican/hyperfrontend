import type { Principal } from '@hyperfrontend/server/identity'
import type { MemoryBlobs } from '../__test-utils__/blobs'
import type { SizeEntry } from './model'
import type { NpmAsk, Sizes } from './sizes'
import { createHash } from 'node:crypto'
import { beforeEach } from 'node:test'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createPromise, promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { memoryReportBlobs } from '../__test-utils__/blobs'
import { reportText, tarballIntegrity } from '../__test-utils__/report'
import { TENANT } from '../state/documents'
import { SIZES } from './model'
import { createSizes, npmVersion } from './sizes'

const NEXUS = '@hyperfrontend/nexus'

/** The caller of every write: the main run's job. */
const PRINCIPAL: Principal = {
  issuer: 'https://issuer.test',
  subject: 'ci:42:main',
  tenant: TENANT,
  roles: ['sizes:write'],
  credential: { kind: 'token', id: 'token-1', scopes: [], via: null },
}

/**
 * npm, answering one version's document with the integrity given, or 404, or failing.
 *
 * @param integrity - The tarball's integrity npm holds; null for a version npm does not know.
 * @returns How a write asks npm.
 */
function npmWith(integrity: string | null): NpmAsk {
  return () =>
    promiseResolve(
      integrity === null
        ? new Response('{}', { status: 404 })
        : new Response(stringify({ dist: { integrity, unpackedSize: 971080, fileCount: 56 } }), { status: 200 })
    )
}

/**
 * npm, never answering.
 *
 * @returns A request refused before it reached npm.
 */
function SILENT(): Promise<Response> {
  return promiseReject(createError('connection refused'))
}

/**
 * The bytes of a body.
 *
 * @param text - Its text.
 * @returns The bytes.
 */
function body(text: string): Buffer {
  return Buffer.from(text)
}

/**
 * A failure record's body.
 *
 * @param reason - Why.
 * @param format - The analyser's format; the current one when omitted.
 * @returns Its bytes.
 */
function failure(reason: string, format = ANALYSER_FORMAT): Buffer {
  return body(stringify({ schema: 1, format, reason, detail: `${reason} on 1.0.0` }))
}

/**
 * The SHA-256 of a body, the name of its blob.
 *
 * @param bytes - The body.
 * @returns Its SHA-256, in hexadecimal.
 */
function digestOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

describe('createSizes', () => {
  let held: Map<string, Map<string, SizeEntry>>
  let blobs: MemoryBlobs
  let audit: ReturnType<typeof memoryAuditLog>
  let metadata: ReturnType<typeof memoryMetadataStore>
  let sizes: Sizes

  beforeEach(() => {
    held = createMap()
    blobs = memoryReportBlobs()
    audit = memoryAuditLog()
    metadata = memoryMetadataStore()
    sizes = createSizes({
      metadata,
      blobs,
      audit,
      held,
      registry: 'https://registry.test',
      now: () => dateParse('2026-12-07T10:00:00.000Z'),
    })
  })

  /**
   * The state of the entry of nexus 1.0.0.
   *
   * @returns Its state, or undefined where none is held.
   */
  const stateOf = (): string | undefined => held.get(NEXUS)?.get('1.0.0')?.state

  describe('putReport', () => {
    it('stores a report npm confirms as verified', async () => {
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect(answer).toEqual({ status: 201, body: { schema: 1, state: 'verified' } })
    })

    it("keeps npm's figures beside the analyser's", async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect((await metadata.get(TENANT, SIZES, `${NEXUS}/1.0.0`))?.value).toEqual(
        expect.objectContaining({ state: 'verified', unpacked: 971080, files: 2, npm: { unpackedSize: 971080, fileCount: 56 } })
      )
    })

    it("refuses a report of a tarball other than npm's", async () => {
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(2)))
      expect(answer.body).toEqual({ schema: 1, state: 'refused' })
    })

    it('keeps a report npm does not know yet unverified', async () => {
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(null))
      expect(answer).toEqual({ status: 201, body: { schema: 1, state: 'unverified' } })
    })

    it('keeps a report unverified where npm does not answer', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), SILENT)
      expect(stateOf()).toBe('unverified')
    })

    it('stores the bytes as a blob under their SHA-256', async () => {
      const bytes = body(reportText())
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))
      expect(blobs.digests()).toEqual([digestOf(bytes)])
    })

    it('records the write in the audit log with its digest', async () => {
      const bytes = body(reportText())
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))
      const { data } = await audit.read(TENANT)
      expect(data.map(({ action, target, detail }) => ({ action, target, detail }))).toEqual([
        { action: 'size.verify', target: `${NEXUS}@1.0.0`, detail: { result: 'verified', blob: digestOf(bytes) } },
        {
          action: 'size.report',
          target: `${NEXUS}@1.0.0`,
          detail: { result: 'stored', format: ANALYSER_FORMAT, blob: digestOf(bytes), replaced: '' },
        },
      ])
    })

    it.each([
      ['no JSON', '{', 'invalid'],
      ['a report that fails its shape', stringify({ schema: 1 }), 'invalid'],
      ['a format above the analyser', reportText({ format: ANALYSER_FORMAT + 1 }), 'format-unknown'],
      ['a report of another version', reportText({ version: '1.0.1' }), 'subject-differs'],
      ['a report of another package', reportText({ name: '@hyperfrontend/features' }), 'subject-differs'],
    ])('answers 422 for %s', async (_case, text, error) => {
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(text), npmWith(tarballIntegrity(1)))
      expect({ status: answer.status, error: answer.body['error'] }).toEqual({ status: 422, error })
    })

    it('answers 200 for the same bytes again and changes nothing', async () => {
      const bytes = body(reportText())
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))
      expect(await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))).toEqual({
        status: 200,
        body: { schema: 1, state: 'verified' },
      })
    })

    it('answers 409 report-differs for other bytes of the format of a verified report', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText({ bytes: 1 })), npmWith(tarballIntegrity(1)))
      expect(answer).toEqual({ status: 409, body: { error: 'report-differs' } })
    })

    it('answers 409 report-differs for other bytes of an unverified report of the same tarball', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(null))
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText({ bytes: 1 })), npmWith(null))
      expect(answer.status).toBe(409)
    })

    it('answers 409 report-older for a report of an older format than the one held', async () => {
      held.set(NEXUS, createMap([['1.0.0', { ...(await storedEntry()), format: ANALYSER_FORMAT + 1 }]]))
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect(answer).toEqual({ status: 409, body: { error: 'report-older' } })
    })

    it('replaces a report of an older format, and removes its blob', async () => {
      const older = await storedEntry()
      held.set(NEXUS, createMap([['1.0.0', { ...older, format: ANALYSER_FORMAT - 1 }]]))
      const bytes = body(reportText())
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))
      expect(blobs.digests()).toEqual([digestOf(bytes)])
    })

    it.each([
      ['an unverified', null],
      ['a refused', tarballIntegrity(3)],
    ])('replaces %s report of its format that measured another tarball', async (_case, integrity) => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(integrity))
      const answer = await sizes.putReport(
        PRINCIPAL,
        NEXUS,
        '1.0.0',
        body(reportText({ integrity: tarballIntegrity(3) })),
        npmWith(tarballIntegrity(3))
      )
      expect({ answer, blobs: blobs.digests().length }).toEqual({
        answer: { status: 201, body: { schema: 1, state: 'verified' } },
        blobs: 1,
      })
    })

    it('goes on to the next write after one whose blob could not be stored', async () => {
      const failing = { ...blobs, put: () => promiseReject(createError('the volume is full')) }
      const once = createSizes({ metadata, blobs: failing, audit, held, registry: 'https://registry.test', now: () => 0 })
      const failed = await once.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1))).then(
        () => 'stored',
        (error: Error) => error.message
      )
      const next = await once.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))
      expect({ failed, next: next.status }).toEqual({ failed: 'the volume is full', next: 201 })
    })

    it('replaces a failure record of its format', async () => {
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))
      const answer = await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect(answer.status).toBe(201)
    })

    /**
     * Stores the report of nexus 1.0.0 in a store of its own, and answers its entry.
     *
     * @returns The verified entry a write would hold.
     */
    async function storedEntry(): Promise<SizeEntry> {
      const own = createMap<string, Map<string, SizeEntry>>()
      const writer = createSizes({
        metadata: memoryMetadataStore(),
        blobs,
        audit,
        held: own,
        registry: 'https://registry.test',
        now: () => 0,
      })
      await writer.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText({ bytes: 7 })), npmWith(tarballIntegrity(1)))
      return own.get(NEXUS)?.get('1.0.0') as SizeEntry
    }
  })

  describe('putFailure', () => {
    it('records a failure of a version npm knows', async () => {
      expect(await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('bound-exceeded'), npmWith(tarballIntegrity(1)))).toEqual({
        status: 201,
        body: { schema: 1, state: 'failed' },
      })
    })

    it('answers 200 for the same failure again', async () => {
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('bound-exceeded'), npmWith(tarballIntegrity(1)))
      expect((await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('bound-exceeded'), npmWith(tarballIntegrity(1)))).status).toBe(200)
    })

    it('replaces a failure of its format that says otherwise', async () => {
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('bound-exceeded'), npmWith(tarballIntegrity(1)))
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))
      expect(held.get(NEXUS)?.get('1.0.0')?.reason).toBe('analyser-error')
    })

    it('refuses a version npm does not know, storing nothing', async () => {
      const answer = await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(null))
      expect({ answer, held: stateOf() }).toEqual({ answer: { status: 409, body: { error: 'version-unknown' } }, held: undefined })
    })

    it('answers 503 where npm does not answer, storing nothing', async () => {
      const answer = await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), SILENT)
      expect({ answer, held: stateOf() }).toEqual({ answer: { status: 503, body: { error: 'npm-unreachable' } }, held: undefined })
    })

    it.each([
      ['a format above the analyser', failure('analyser-error', ANALYSER_FORMAT + 1), 'format-unknown'],
      ['a reason of no such name', failure('transient'), 'invalid'],
    ])('answers 422 for %s', async (_case, bytes, error) => {
      expect((await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', bytes, npmWith(tarballIntegrity(1)))).body).toEqual(
        expect.objectContaining({ error })
      )
    })

    it('answers 409 report-verified over a verified report of its format', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect(await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))).toEqual({
        status: 409,
        body: { error: 'report-verified' },
      })
    })

    it('answers 409 report-older over anything of a newer format', async () => {
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error', ANALYSER_FORMAT), npmWith(tarballIntegrity(1)))
      const entry = held.get(NEXUS)?.get('1.0.0') as SizeEntry
      held.set(NEXUS, createMap([['1.0.0', { ...entry, format: ANALYSER_FORMAT + 1 }]]))
      expect((await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))).body).toEqual({
        error: 'report-older',
      })
    })

    it.each([
      ['an unverified', null],
      ['a refused', tarballIntegrity(2)],
    ])('replaces %s report of its format and removes its blob', async (_case, integrity) => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(integrity))
      await sizes.putFailure(PRINCIPAL, NEXUS, '1.0.0', failure('analyser-error'), npmWith(tarballIntegrity(1)))
      expect({ state: stateOf(), blobs: blobs.digests() }).toEqual({ state: 'failed', blobs: [] })
    })
  })

  describe('verify', () => {
    it('verifies an unverified report once npm knows its tarball', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(null))
      expect((await sizes.verify(NEXUS, '1.0.0', npmWith(tarballIntegrity(1))))?.state).toBe('verified')
    })

    it('leaves an entry that is not unverified alone, without asking npm', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(tarballIntegrity(1)))
      expect((await sizes.verify(NEXUS, '1.0.0', SILENT))?.state).toBe('verified')
    })

    it('answers null for a version with no entry', async () => {
      expect(await sizes.verify(NEXUS, '9.9.9', SILENT)).toBeNull()
    })

    it('leaves alone a report replaced while npm was asked', async () => {
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText()), npmWith(null))
      let release: () => void = () => undefined
      const asked: NpmAsk = (url) =>
        createPromise<Response>((resolve) => {
          release = () => void npmWith(tarballIntegrity(1))(url).then(resolve)
        })
      const pending = sizes.verify(NEXUS, '1.0.0', asked)
      await sizes.putReport(PRINCIPAL, NEXUS, '1.0.0', body(reportText({ integrity: tarballIntegrity(4) })), npmWith(null))
      release()
      expect((await pending)?.integrity).toBe(tarballIntegrity(4))
    })
  })
})

describe('npmVersion', () => {
  it('reads a document without figures as one without', async () => {
    const ask: NpmAsk = () => promiseResolve(new Response(stringify({ dist: { integrity: 7, unpackedSize: -1 } }), { status: 200 }))
    expect(await npmVersion(ask, 'https://registry.test', NEXUS, '1.0.0')).toEqual({
      kind: 'found',
      integrity: null,
      figures: { unpackedSize: null, fileCount: null },
    })
  })

  it('reads any status but 200 and 404 as unreachable', async () => {
    const ask: NpmAsk = () => promiseResolve(new Response('', { status: 500 }))
    expect(await npmVersion(ask, 'https://registry.test', NEXUS, '1.0.0')).toEqual({ kind: 'unreachable' })
  })

  it('reads a body that is no object as one without a tarball', async () => {
    const ask: NpmAsk = () => promiseResolve(new Response('[]', { status: 200 }))
    expect((await npmVersion(ask, 'https://registry.test', NEXUS, '1.0.0')).kind).toBe('found')
  })

  it('asks for the version at its address, the scope kept', async () => {
    const asked: string[] = []
    await npmVersion(
      (url) => promiseResolve(void asked.push(url)).then(() => new Response('', { status: 404 })),
      'https://registry.test',
      NEXUS,
      '1.0.0'
    )
    expect(asked).toEqual(['https://registry.test/@hyperfrontend%2Fnexus/1.0.0'])
  })
})
