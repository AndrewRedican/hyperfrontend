import type { Route, ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { IdentityStep, MaybeIdentified, Principal } from '@hyperfrontend/server/identity'
import type { BlobStore, MetadataStore } from '@hyperfrontend/server/store'
import type { SemVer } from '@hyperfrontend/versioning/semver/models'
import type { Trust } from '../identity/trust'
import type { NameSettings } from '../settings'
import type { ReleaseSummary } from '../state/documents'
import type { ListedRelease, ReleaseListDocument, SelectionDocument } from '../wire/answers'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { guard, route } from '@hyperfrontend/server'
import { compare } from '@hyperfrontend/versioning/semver/compare'
import { parseVersion } from '@hyperfrontend/versioning/semver/parse'
import { releaseStore } from '../state/store'
import { refusal } from '../wire/answers'
import { isDigest, isName, isVersion } from '../wire/names'
import { answerListing, artifactHeaders, contentTypeOf, isHeld } from './headers'
import { readRange, selectHighest } from './select'

/** What every read is made with. */
export interface ReadService {
  /** The summaries, path documents and pointers. */
  readonly metadata: MetadataStore
  /** The files, manifests and tarballs. */
  readonly blobs: BlobStore
  /** The tenants and names, and who may read what. */
  readonly trust: Trust
  /** The identity step of every read, which refuses with the one 404. */
  readonly readers: IdentityStep<MaybeIdentified>
}

/** The names a read's path carries. */
type ReadParams = Readonly<Record<string, string>>

/** A blob a read answers with: where it is held, how long it is and what it is served as. */
interface ServedBlob {
  /** The tenant that holds it. */
  readonly tenant: string
  /** Its SHA-256, under which it is held and which is its entity tag. */
  readonly sha256: string
  /** Its length, which the answer declares. */
  readonly size: number
  /** The media type it is served as. */
  readonly type: string
}

/** A read's handler, behind the identity step. */
type ReadHandler = (request: ServiceRequest<ReadParams>, context: StepContext<MaybeIdentified>) => Promise<ServiceResponse>

// note: How many releases a page of a list holds.
const PAGE = 100

// note: The path of a release's manifest, which a manifest never lists.
const MANIFEST_PATH = 'hf-release.json'

// note: The media types of a release's manifest and its tarball.
const JSON_TYPE = 'application/json; charset=utf-8'
const GZIP_TYPE = 'application/gzip'

/**
 * Finds the first part of a request that fails its shape.
 *
 * @param checks - Each part's member and whether it holds, in the order the path names them.
 * @returns The member of the first that does not, or null.
 */
function misshapen(checks: readonly (readonly [string, boolean])[]): string | null {
  return checks.find(([, holds]) => !holds)?.[0] ?? null
}

/**
 * Parses a version the host took.
 *
 * @param version - A version that passed the host's rule.
 * @returns Its parsed form.
 */
function parsed(version: string): SemVer {
  return parseVersion(version).version as SemVer
}

/**
 * Builds the routes of every read: the releases of a name, a release's manifest and tarball, one file of a release by its digest, and the
 * highest version a range admits. Each checks in the order of the specification: the shapes of the path and the query before any store is
 * read, then the tenant and the name in the current settings, then the documents, then withdrawal and visibility, and only then an
 * `If-None-Match`, so a caller who may not read a release gets the one 404 whatever it holds. Missing, hidden and nobody are the same 404.
 * Once the path's shapes hold, each notes on the request's event what it was asked for: the name, the version, or the release a file is of.
 *
 * @param service - What every read is made with.
 * @returns The routes, by name, for the kernel's router.
 *
 * @example Mounting the reads of a service
 * ```typescript
 * import { router } from '@hyperfrontend/server'
 *
 * declare const service: ReadService
 *
 * const reads = router(readRoutes(service))
 * // GET /v1/hyperfrontend/select/demo-clock-shell?range=%5E0.3.0 answers { schema: 1, name: 'demo-clock-shell', version: '0.3.0', ... }
 * ```
 */
export function readRoutes(service: ReadService): Record<string, Route> {
  const { trust, readers } = service
  const hidden = (principal: Principal | null): never => readers.refuse(principal, { hide: true })
  const readable = (
    summaries: readonly ReleaseSummary[],
    principal: Principal | null,
    tenant: string,
    name: NameSettings
  ): ReleaseSummary[] =>
    summaries.filter((summary) => !name.withdrawn.includes(summary.version) && trust.mayRead(principal, tenant, name, summary.visibility))
  const serve = async (
    request: ServiceRequest<ReadParams>,
    context: StepContext<MaybeIdentified>,
    blob: ServedBlob,
    visibility: 'public' | 'private'
  ): Promise<ServiceResponse> => {
    const headers = artifactHeaders(visibility, blob.sha256, blob.type)
    if (isHeld(request, headers['ETag'] as string)) {
      return { status: 304, headers, body: null }
    }
    const stored = await service.blobs.get(blob.tenant, blob.sha256)
    if (stored === null) {
      context.report('blob-missing', createError('a blob a release names is not in the store'))
      return refusal(500, 'blob-missing', null)
    }
    // why: a HEAD answers the same head, so the blob's file is never opened for one
    return {
      status: 200,
      headers: { ...headers, 'Content-Length': `${blob.size}` },
      body: request.method === 'HEAD' ? null : stored.stream(),
    }
  }
  const list: ReadHandler = async (request, context) => {
    const { principal } = context
    const { tenant = '', name = '' } = request.params
    const after = request.query.getAll('after')
    const member = misshapen([
      ['tenant', isName(tenant)],
      ['name', isName(name)],
      ['after', after.length === 0 || (after.length === 1 && isVersion(after[0] as string))],
    ])
    if (member !== null) {
      return refusal(400, 'invalid', member)
    }
    context.annotate('name', name)
    const settings = trust.name(tenant, name) ?? hidden(principal)
    const releases = readable(await releaseStore(service.metadata, tenant).summaries(name), principal, tenant, settings)
    if (releases.length === 0) {
      return hidden(principal)
    }
    const below = after.length === 0 ? null : parsed(after[0] as string)
    const ordered = releases
      .map((summary) => ({ summary, version: parsed(summary.version) }))
      .sort((left, right) => compare(right.version, left.version))
      .filter(({ version }) => below === null || compare(version, below) < 0)
    const page = ordered.slice(0, PAGE).map(
      ({ summary }): ListedRelease => ({
        version: summary.version,
        package: summary.package,
        release: summary.release,
        tarball: summary.tarball,
        visibility: summary.visibility,
        receivedAt: summary.receivedAt,
      })
    )
    const document: ReleaseListDocument = {
      schema: 1,
      name,
      releases: page,
      next: ordered.length > PAGE ? (page[PAGE - 1] as ListedRelease).version : null,
    }
    return answerListing(request, document, principal !== null)
  }
  const select: ReadHandler = async (request, context) => {
    const { principal } = context
    const { tenant = '', name = '' } = request.params
    const range = readRange(request.query.getAll('range'))
    const member = misshapen([
      ['tenant', isName(tenant)],
      ['name', isName(name)],
      ['range', range !== null],
    ])
    if (member !== null || range === null) {
      return refusal(400, 'invalid', member)
    }
    context.annotate('name', name)
    const settings = trust.name(tenant, name) ?? hidden(principal)
    const releases = readable(await releaseStore(service.metadata, tenant).summaries(name), principal, tenant, settings)
    const version = selectHighest(
      range,
      releases.map((summary) => summary.version)
    )
    const chosen = releases.find((summary) => summary.version === version) ?? hidden(principal)
    const document: SelectionDocument = {
      schema: 1,
      name,
      package: chosen.package,
      version: chosen.version,
      release: chosen.release,
      tarball: chosen.tarball,
    }
    return answerListing(request, document, principal !== null)
  }
  const byVersion =
    (kind: 'manifest' | 'tarball'): ReadHandler =>
    async (request, context) => {
      const { principal } = context
      const { tenant = '', name = '', version = '' } = request.params
      const member = misshapen([
        ['tenant', isName(tenant)],
        ['name', isName(name)],
        ['version', isVersion(version)],
      ])
      if (member !== null) {
        return refusal(400, 'invalid', member)
      }
      context.annotate('name', name)
      context.annotate('version', version)
      const settings = trust.name(tenant, name) ?? hidden(principal)
      const summary = (await releaseStore(service.metadata, tenant).summary(name, version))?.value ?? hidden(principal)
      if (settings.withdrawn.includes(version) || !trust.mayRead(principal, tenant, settings, summary.visibility)) {
        return hidden(principal)
      }
      const blob =
        kind === 'manifest'
          ? { tenant, sha256: summary.release, size: summary.manifestSize, type: JSON_TYPE }
          : { tenant, sha256: summary.tarball, size: summary.tarballSize, type: GZIP_TYPE }
      return serve(request, context, blob, summary.visibility)
    }
  const artifact: ReadHandler = async (request, context) => {
    const { principal } = context
    const { tenant = '', digest = '', path = '' } = request.params
    const member = misshapen([
      ['tenant', isName(tenant)],
      ['digest', isDigest(digest)],
    ])
    if (member !== null) {
      return refusal(400, 'invalid', member)
    }
    // why: a release's digest is 64 characters a line has no use for whole; its first 16 name it, as the audit log's records do
    context.annotate('release', digest.slice(0, 16))
    if (trust.tenant(tenant) === null) {
      return hidden(principal)
    }
    const store = releaseStore(service.metadata, tenant)
    const pointer = (await store.pointer(digest))?.value ?? hidden(principal)
    const settings = trust.name(tenant, pointer.name) ?? hidden(principal)
    const summary = (await store.summary(pointer.name, pointer.version))?.value ?? null
    if (
      summary?.release !== digest ||
      settings.withdrawn.includes(summary.version) ||
      !trust.mayRead(principal, tenant, settings, summary.visibility)
    ) {
      return hidden(principal)
    }
    const listed =
      path === MANIFEST_PATH
        ? { path, size: summary.manifestSize, sha256: digest }
        : ((await store.pathDocument(digest, path)) ?? hidden(principal))
    if (listed.path !== path) {
      return hidden(principal)
    }
    return serve(request, context, { tenant, sha256: listed.sha256, size: listed.size, type: contentTypeOf(path) }, summary.visibility)
  }
  return {
    list: route('GET', '/v1/:tenant/releases/:name', guard(readers.step, list)),
    manifest: route('GET', '/v1/:tenant/releases/:name/:version/manifest', guard(readers.step, byVersion('manifest'))),
    tarball: route('GET', '/v1/:tenant/releases/:name/:version/tarball', guard(readers.step, byVersion('tarball'))),
    artifact: route('GET', '/v1/:tenant/artifacts/:digest/*path', guard(readers.step, artifact)),
    select: route('GET', '/v1/:tenant/select/:name', guard(readers.step, select)),
  }
}
