import type { Handler, ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { Identified, Principal } from '@hyperfrontend/server/identity'
import type { AuditLog, BlobStore, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { Trust } from '../identity/trust'
import type { Limits } from '../limits'
import type { TenantSettings } from '../settings'
import type { DigestPointer, PathDocument, ReleaseSummary } from '../state/documents'
import type { ReleaseStore } from '../state/store'
import type { PublishDocument } from '../wire/answers'
import type { VerifiedUpload } from './verify'
import { createHash } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { jsonResponse } from '@hyperfrontend/server'
import { actor, credentialKey } from '@hyperfrontend/server/identity'
import { callerReference } from '../identity/claims'
import { documentBytes, MAX_DOCUMENT_BYTES } from '../state/documents'
import { releaseStore } from '../state/store'
import { refusal } from '../wire/answers'
import { isName, isVersion } from '../wire/names'
import { isUploadRefusal, verifyUpload } from './verify'

/** The stores a publish writes. */
export interface PublishStores {
  /** The summaries, path documents, pointers and counts. */
  readonly metadata: MetadataStore
  /** The files, manifests and tarballs. */
  readonly blobs: BlobStore
  /** The record of every publish and refusal. */
  readonly audit: AuditLog
  /** The spent records of workload tokens. */
  readonly keyValue: KeyValueStore
}

/** What the publish route is made with. */
export interface PublishService {
  /** Where everything is kept. */
  readonly stores: PublishStores
  /** Who may publish what. */
  readonly trust: Trust
  /** The counts a publish is held to. */
  readonly limits: Limits
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** The data directory, whose volume must keep its floor free. */
  readonly directory: string
  /** The bytes free on the volume of a directory. */
  readonly freeBytes: (directory: string) => number
}

/** The names a publish's path carries. */
type PublishParams = Readonly<Record<string, string>>

/** The tarball of a publish: its bytes and their SHA-256. */
interface Tarball {
  /** The bytes as uploaded. */
  readonly bytes: Uint8Array
  /** Their SHA-256. */
  readonly sha256: string
}

/** Everything checked about one publish, ready to store. */
interface Checked {
  /** The tenant's documents. */
  readonly store: ReleaseStore
  /** The name and the version of the path. */
  readonly name: string
  /** The version. */
  readonly version: string
  /** The upload, verified. */
  readonly upload: VerifiedUpload
  /** The tarball's bytes and SHA-256. */
  readonly tarball: Tarball
  /** The summary held under the name and version, or null for a new release. */
  readonly held: ReleaseSummary | null
  /** The blobs to put, by digest, each with its bytes. */
  readonly blobs: ReadonlyMap<string, Uint8Array>
  /** The bytes this release adds to the tenant's count. */
  readonly added: number
}

// note: The largest tarball, the floor the volume keeps free, and how many releases a name holds.
const MAX_TARBALL_BYTES = 16777216
const VOLUME_FLOOR_BYTES = 268435456
const MOST_RELEASES = 1000

// note: How long past a token's last possible life its spent record is kept: the verifier's skew of a minute, and as much again, and a minute for a slow body.
const SPENT_GRACE_MS = 180000

// note: The statuses of a refusal after identity that the audit log records; a 400, a 401 and a 429 are not a publisher's act on a release.
const AUDITED = [403, 409, 411, 413, 415, 422, 503, 507]

/**
 * Names the spent record of a workload token: the SHA-256 of its credential key, which holds spaces and an issuer's URL the store's key rule refuses.
 *
 * @param principal - The caller.
 * @returns `spent/<64 hexadecimal characters>`.
 */
function spentKey(principal: Principal): string {
  return `spent/${createHash('sha256').update(credentialKey(principal)).digest('hex')}`
}

/**
 * Builds the path documents of a release and refuses to go on when one of them or the summary would pass its bound.
 *
 * @param upload - The verified upload.
 * @param summary - The summary to write, or null where the release is held.
 * @returns The path documents.
 * @throws {Error} When a document weighs more than 768 bytes, which the rules of the names and paths make impossible: a 500 that has written nothing.
 *
 * @example The path documents of a release of one file
 * ```typescript
 * measuredPaths({ release, manifest, files: [{ path: 'index.mjs', size: 22, sha256, bytes }] }, null)
 * // => [{ schema: 1, path: 'index.mjs', size: 22, sha256 }]
 * ```
 */
export function measuredPaths(upload: VerifiedUpload, summary: ReleaseSummary | null): readonly PathDocument[] {
  const documents: PathDocument[] = upload.files.map((file) => ({ schema: 1, path: file.path, size: file.size, sha256: file.sha256 }))
  if ([summary, ...documents].some((document) => documentBytes(document) > MAX_DOCUMENT_BYTES)) {
    throw createError('a document of the release passes its bound of 768 bytes')
  }
  return documents
}

/**
 * Lists the blobs a publish puts, each digest once: every file, the manifest, and the tarball unless the release is held with other tarball bytes.
 *
 * @param upload - The verified upload.
 * @param tarball - The tarball's bytes and SHA-256.
 * @param held - The summary held under the name and version, or null.
 * @returns The blobs by digest.
 */
function blobsOf(upload: VerifiedUpload, tarball: Checked['tarball'], held: ReleaseSummary | null): ReadonlyMap<string, Uint8Array> {
  const blobs = createMap<string, Uint8Array>(upload.files.map((file) => [file.sha256, file.bytes]))
  blobs.set(upload.release, upload.manifest)
  // why: a release keeps the first tarball it was uploaded with, since every lockfile pins its bytes; another platform's pack of the same files is not stored
  if (held === null || held.tarball === tarball.sha256) {
    blobs.set(tarball.sha256, tarball.bytes)
  }
  return blobs
}

/**
 * Builds the publish handler, which stands behind the identity step, the role check and the count per credential. It checks the request in
 * the order of the specification before a byte of the body is read, holds one publish at a time, verifies the upload, and stores it in an
 * order every step of which is safe to repeat, so a crash leaves nothing half-visible and the count high, and a retry completes the release.
 *
 * @param service - What the route is made with.
 * @returns The handler of `PUT /v1/{tenant}/releases/{name}/{version}`.
 *
 * @example Mounting the publish route with its ceiling
 * ```typescript
 * import { chain, guard, route } from '@hyperfrontend/server'
 *
 * route('PUT', '/v1/:tenant/releases/:name/:version', guard(chain(callers.step, requireRole('releases:publish'), limits.perCredential), publishHandler(service)), { requestTimeoutMs: 120000 })
 * ```
 */
export function publishHandler(service: PublishService): Handler<Identified, PublishParams> {
  const { stores, trust } = service
  let busy = false
  return async (request: ServiceRequest<PublishParams>, context: StepContext<Identified>): Promise<ServiceResponse> => {
    const { principal } = context
    const { tenant = '', name = '', version = '' } = request.params
    const target = isName(name) && isVersion(version) ? `${name}@${version}` : null
    const refuse = async (
      status: number,
      code: string,
      member: string | null,
      headers?: Readonly<Record<string, string>>
    ): Promise<ServiceResponse> => {
      context.annotate('failure', code)
      if (AUDITED.includes(status)) {
        await stores.audit.append(trust.tenant(tenant) === null ? principal.tenant : tenant, {
          action: 'release.refuse',
          actor: actor(principal),
          target,
          detail: member === null ? { code } : { code, member },
        })
      }
      return refusal(status, code, member, headers)
    }
    const shape = [
      ['tenant', isName(tenant)],
      ['name', isName(name)],
      ['version', isVersion(version)],
    ].find(([, holds]) => holds === false)
    if (shape !== undefined) {
      return refuse(400, 'invalid', shape[0] as string)
    }
    // why: a route's line carries its name and never the path, so what was published, and by whom, is noted for the line to say
    context.annotate('name', name)
    context.annotate('version', version)
    context.annotate('publisher', callerReference(principal))
    const settings = trust.name(tenant, name)
    if (settings === null || !trust.mayPublish(principal, tenant, settings)) {
      return refuse(403, 'forbidden', null)
    }
    return service.limits.perName(request, context, async () => {
      const spent = principal.credential.kind === 'bearer' ? await stores.keyValue.get(tenant, spentKey(principal)) : null
      if (spent !== null && Buffer.from(spent.value).toString('utf8') !== target) {
        return refuse(403, 'token-spent', null)
      }
      if (settings.withdrawn.includes(version)) {
        return refuse(409, 'release-withdrawn', null)
      }
      if (request.headers['content-type'] !== 'application/gzip') {
        return refuse(415, 'media-type', null)
      }
      if (request.body.length === null) {
        return refuse(411, 'length-required', null)
      }
      if (request.body.length > MAX_TARBALL_BYTES) {
        return refuse(413, 'tarball-too-large', 'tarball')
      }
      if (service.freeBytes(service.directory) < VOLUME_FLOOR_BYTES) {
        return refuse(507, 'volume-full', null)
      }
      if (busy) {
        return refuse(503, 'busy', null, { 'Retry-After': '5' })
      }
      busy = true
      try {
        const body = await request.body.bytes(MAX_TARBALL_BYTES)
        const upload = await verifyUpload(body, { package: settings.package, version })
        if (isUploadRefusal(upload)) {
          return await refuse(upload.status, upload.code, upload.member)
        }
        const store = releaseStore(stores.metadata, tenant)
        const tarball = { bytes: body, sha256: createHash('sha256').update(body).digest('hex') }
        const held = (await store.summary(name, version))?.value ?? null
        if (held !== null && held.release !== upload.release) {
          return await refuse(409, 'release-differs', null)
        }
        const pointer = held === null ? await store.pointer(upload.release) : null
        const named = pointer === null ? null : await store.summary(pointer.value.name, pointer.value.version)
        if (pointer !== null && `${pointer.value.name}@${pointer.value.version}` !== target && named?.value.release === upload.release) {
          return await refuse(409, 'release-elsewhere', null)
        }
        if (held === null && (await store.summaries(name)).length >= MOST_RELEASES) {
          return await refuse(409, 'name-full', null)
        }
        const blobs = blobsOf(upload, tarball, held)
        let added = 0
        for (const [digest, bytes] of blobs) {
          added += (await stores.blobs.exists(tenant, digest)) ? 0 : bytes.length
        }
        const quota = (trust.tenant(tenant) as TenantSettings).quotaBytes
        if ((await store.usage()) + added > quota && (await store.recount(stores.blobs)) + added > quota) {
          return await refuse(507, 'quota-exceeded', null)
        }
        return await storeRelease({ store, name, version, upload, tarball, held, blobs, added }, request, context, refuse)
      } finally {
        busy = false
      }
    })
  }

  /**
   * Stores a checked release in the order of the specification: the spent record, the count, the blobs, the path documents, the pointer, then
   * the summary, which is the commit, and the audit record. On a held release it runs every step but the commit again, which mends a blob
   * a power loss took.
   *
   * @param checked - The release after every check of the step table passed.
   * @param request - The publish.
   * @param context - The publish's context, with its caller.
   * @param refuse - How the handler refuses.
   * @returns 201 for a new release, 200 for a held one, or a refusal.
   */
  async function storeRelease(
    checked: Checked,
    request: ServiceRequest<PublishParams>,
    context: StepContext<Identified>,
    refuse: (status: number, code: string, member: string | null) => Promise<ServiceResponse>
  ): Promise<ServiceResponse> {
    const { store, name, version, upload, tarball, held, blobs, added } = checked
    const { principal } = context
    const tenant = request.params['tenant'] as string
    const settings = trust.name(tenant, name) as NonNullable<ReturnType<Trust['name']>>
    const files = upload.files.length
    const bytes = upload.files.reduce((total, file) => total + file.size, 0)
    const summary: ReleaseSummary | null =
      held === null
        ? {
            schema: 1,
            version,
            package: settings.package,
            release: upload.release,
            tarball: tarball.sha256,
            visibility: settings.visibility,
            files,
            bytes,
            manifestSize: upload.manifest.length,
            tarballSize: tarball.bytes.length,
            receivedAt: service.now(),
          }
        : null
    const paths = measuredPaths(upload, summary)
    if (principal.credential.kind === 'bearer') {
      const key = spentKey(principal)
      const value = Buffer.from(`${name}@${version}`)
      const ttlMs = max(1000, trust.tokenLifetimeMs(principal.issuer) + SPENT_GRACE_MS)
      if (!(await stores.keyValue.compareAndSet(tenant, key, null, value, { ttlMs }))) {
        const spent = await stores.keyValue.get(tenant, key)
        // why: a record that expired between the two reads belongs to a token that can no longer verify, so it binds nothing
        if (spent !== null && Buffer.compare(Buffer.from(spent.value), value) !== 0) {
          return refuse(403, 'token-spent', null)
        }
      }
    }
    await store.addUsage(added)
    for (const [digest, blob] of blobs) {
      await stores.blobs.put(tenant, digest, blob)
    }
    for (const document of paths) {
      await store.createPath(upload.release, document)
    }
    const pointer = await store.pointer(upload.release)
    const named: DigestPointer = { schema: 1, name, version }
    if (pointer === null || pointer.value.name !== name || pointer.value.version !== version) {
      await store.putPointer(upload.release, named, pointer?.version ?? null)
    }
    let kept = held
    if (summary !== null && !(await store.createSummary(summary, name))) {
      kept = (await store.summary(name, version))?.value ?? null
      if (kept?.release !== upload.release) {
        return refuse(409, 'release-differs', null)
      }
    }
    const applied = kept === null
    await stores.audit.append(tenant, {
      action: 'release.publish',
      actor: actor(principal),
      target: `${name}@${version}`,
      detail: { release: upload.release.slice(0, 16), applied, files, bytes, added },
    })
    const answer: PublishDocument = {
      schema: 1,
      applied,
      name,
      package: kept?.package ?? settings.package,
      version,
      release: upload.release,
      tarball: kept?.tarball ?? tarball.sha256,
      files,
      bytes,
    }
    return jsonResponse(applied ? 201 : 200, answer, { 'Cache-Control': 'no-store' })
  }
}
