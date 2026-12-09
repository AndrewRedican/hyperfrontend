/* lint-disable workspace/lib-require-jsdoc-example */
import type { Readable } from 'node:stream'
import type { BaseContext, ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { IdentityStep, MaybeIdentified, Principal } from '@hyperfrontend/server/identity'
import type { Egress, EgressSubject } from '../egress'
import type { Release } from '../git/slots'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { statfsSync } from 'node:fs'
import { Readable as ReadableStream } from 'node:stream'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { addressKey } from '@hyperfrontend/server/shield'
import { repositoryDirectory } from '../data-dir'
import { accessOf, meets, narrowedBy, NEEDS } from '../registry/access'
import { isRepositoryName } from '../registry/repositories'
import { judgePath } from '../shield'

/** A Git service the transport runs. */
export type GitService = 'git-upload-pack' | 'git-receive-pack'

/** Which of the three routes a request came by. */
export type TransportRoute = 'info-refs' | 'upload-pack' | 'receive-pack'

/** What the transport works with. */
export interface TransportDeps {
  /** The running instance. */
  readonly runtime: ForgeRuntime
  /** The registry. */
  readonly registry: Registry
  /** The transport's identity step, Basic tokens alone. */
  readonly identity: IdentityStep<MaybeIdentified>
  /** The anonymous egress budgets. */
  readonly egress: Egress
}

/** What the slots, the lock and the counts taken for one transfer give back. */
export interface Held {
  /** The transport slot. */
  readonly slot: Release
  /** The write lock of a push, or `null`. */
  readonly lock: Release | null
  /** The transfer counted against the repository. */
  readonly transfer: Release
  /** The transfer counted against an anonymous address, or `null`. */
  readonly address: Release | null
}

/** A request the checks let through: everything its transfer needs. */
export interface Ticket {
  /** The service. */
  readonly service: GitService
  /** Whether it is an advertisement. */
  readonly advertise: boolean
  /** The repository's record. */
  readonly record: RepositoryRecord
  /** The repository's directory. */
  readonly directory: string
  /** The checked `Git-Protocol`, or `null`. */
  readonly protocol: string | null
  /** Whether the body is gzip. */
  readonly gzip: boolean
  /** The caller, or `null` for nobody. */
  readonly principal: Principal | null
  /** What the egress is counted against. */
  readonly subject: EgressSubject
  /** The body, for a POST. */
  readonly source: Readable | null
  /** The most bytes after inflation. */
  readonly inflatedLimit: number
  /** What was taken, given back when the transfer ends. */
  readonly held: Held
}

// note: The bounds of upload-pack's body: 1 MiB on the wire, 10 MiB inflated.
const UPLOAD_WIRE = 1048576
const UPLOAD_INFLATED = 10485760

// note: How long a push waits for its repository's lock, and any transfer for a slot.
const LOCK_WAIT_MS = 60000
const SLOT_WAIT_MS = 10000

const NAMESPACE = /^[a-z0-9][a-z0-9-]{0,38}$/
const PROTOCOL_KEY = /^[A-Za-z0-9-]+$/
const PROTOCOL_VALUE = /^[A-Za-z0-9.-]+$/

/**
 * Tells whether one colon-separated part of `Git-Protocol` is a key, or a key, `=` and a value.
 *
 * @param part - One colon-separated part of the header.
 * @returns `true` for such a part.
 */
function isProtocolPart(part: string): boolean {
  const equals = part.indexOf('=')
  return equals === -1 ? PROTOCOL_KEY.test(part) : PROTOCOL_KEY.test(part.slice(0, equals)) && PROTOCOL_VALUE.test(part.slice(equals + 1))
}

/**
 * Reads the `Git-Protocol` header, which becomes a child's environment: at most 256 characters of its grammar.
 *
 * @param request - A transport request.
 * @returns The value, or `null` when absent.
 */
export function protocolOf(request: ServiceRequest): string | null {
  const value = request.headers['git-protocol']
  if (value === undefined) return null
  if (typeof value !== 'string' || value.length > 256 || !value.split(':').every(isProtocolPart))
    throw httpError(400, 'malformed-git-protocol')
  return value
}

/**
 * Tells whether a protocol asks for version 2: the highest `version=` it names is 2.
 *
 * @param protocol - The checked protocol, or `null`.
 * @returns `true` for version 2.
 */
export function isVersionTwo(protocol: string | null): boolean {
  const versions = (protocol ?? '')
    .split(':')
    .filter((part) => /^version=[0-9]+$/.test(part))
    .map((part) => Number(part.slice('version='.length)))
  return versions.length > 0 && versions.reduce((highest, version) => (version > highest ? version : highest), 0) === 2
}

/**
 * Judges a transport request, steps 3a to 17 of the specification in order; the first that refuses answers, and nothing before the spawn
 * runs a child. A lone flush posted to `receive-pack` is Git's probe before a large push, answered at once.
 *
 * @param deps - The runtime, the registry, the identity step and the egress.
 * @param request - The transport request.
 * @param context - Its context, with the caller.
 * @param route - The route it came by.
 * @returns The ticket of the transfer, or the probe's answer.
 */
export async function judgeTransfer(
  deps: TransportDeps,
  request: ServiceRequest<Readonly<Record<string, string>>>,
  context: BaseContext & MaybeIdentified,
  route: TransportRoute
): Promise<Ticket | ServiceResponse> {
  const { runtime, registry, identity, egress } = deps
  const { settings, tenant } = runtime
  const principal = context.principal
  const scopes = principal?.credential.scopes ?? null
  if (scopes !== null && !scopes.includes('git:read') && !scopes.includes('git:write')) throw httpError(403, 'scope-missing')
  const advertise = route === 'info-refs'
  const asked = advertise ? request.query.get('service') : `git-${route}`
  if (asked === null) throw httpError(403, 'dumb-protocol')
  if (asked !== 'git-upload-pack' && asked !== 'git-receive-pack') throw httpError(403, 'service-unknown')
  if (request.method === 'HEAD') throw httpError(405, 'method-not-allowed', { Allow: advertise ? 'GET' : 'POST' })
  const service: GitService = asked
  const need = NEEDS[advertise ? `git.info-refs:${service}` : `git.${route}`] as 'read' | 'write'
  const namespace = request.params['ns'] as string
  const name = (request.params['repo'] as string).replace(/\.git$/, '')
  const listed = settings.namespaces.includes(namespace)
  if (!listed) judgePath(runtime.shield, request, context)
  const found = listed && NAMESPACE.test(namespace) && isRepositoryName(namespace, name) ? await registry.find(namespace, name) : null
  const level = found === null ? 'none' : narrowedBy(await accessOf(settings, registry.collections, tenant, principal, found.value), scopes)
  if (found === null || !meets(level, need)) return identity.refuse(principal, { hide: found === null || !meets(level, 'read') })
  const record = found.value
  registry.preparation.gate(record)
  const transfer = registry.transfers.begin(record.id)
  const taken: Release[] = [transfer]
  try {
    if (need === 'write' && record.mirror?.direction === 'pull') throw httpError(403, 'mirror-read-only')
    const post = request.method === 'POST'
    const type = String(request.headers['content-type']).split(';')[0]?.trim().toLowerCase()
    if (post && type !== `application/x-${service}-request`) throw httpError(415, 'media-type')
    const encoding = request.headers['content-encoding']
    if (post && encoding !== undefined && !['identity', 'gzip', 'x-gzip'].includes(encoding.toLowerCase()))
      throw httpError(415, 'content-encoding')
    const protocol = protocolOf(request)
    const wire = service === 'git-receive-pack' ? record.pushLimitBytes : UPLOAD_WIRE
    if (post && request.body.length !== null && request.body.length > wire) throw httpError(413, 'body-too-large')
    let source: Readable | null = null
    if (post && service === 'git-receive-pack' && request.body.length === 4) {
      const probe = await request.body.bytes(4)
      if (probe.toString('latin1') === '0000') {
        transfer()
        return {
          status: 200,
          headers: { 'Content-Type': 'application/x-git-receive-pack-result', 'Cache-Control': 'no-cache, max-age=0, must-revalidate' },
          body: null,
        }
      }
      source = ReadableStream.from([probe])
    }
    if (need === 'write') {
      if (!runtime.lease.held()) throw httpError(503, 'instance-lease-lost', { 'Retry-After': '10' })
      const volume = statfsSync(runtime.layout.root)
      if (volume.bavail * volume.bsize < runtime.values.limits.FORGE_MIN_FREE_BYTES) throw httpError(507, 'volume-full')
    }
    const anonymous = principal === null
    const subject: EgressSubject = {
      address: addressKey(context.client.address),
      client: context.client.address,
      repository: record.id,
      method: request.method,
      path: request.path,
    }
    let address: Release | null = null
    if (anonymous) {
      await egress.check(subject)
      address = runtime.pools.transfers.take(subject.address)
      if (address === null) throw httpError(429, 'too-many-transfers', { 'Retry-After': '10' })
      taken.push(address)
    }
    let lock: Release | null = null
    if (service === 'git-receive-pack' && !advertise) {
      lock = await registry.locks.acquire(record.id, LOCK_WAIT_MS, context.signal)
      if (lock === null) throw httpError(503, 'repository-busy', { 'Retry-After': '30' })
      taken.push(lock)
    }
    const slot = await runtime.pools.transport.acquire(anonymous, SLOT_WAIT_MS, context.signal)
    if (slot === null) throw httpError(503, 'busy', { 'Retry-After': '10' })
    return freeze({
      service,
      advertise,
      record,
      directory: repositoryDirectory(runtime.layout, record.id),
      protocol,
      gzip: encoding !== undefined && encoding.toLowerCase() !== 'identity',
      principal,
      subject,
      source: post ? (source ?? request.body.stream(wire)) : null,
      inflatedLimit: service === 'git-receive-pack' ? record.pushLimitBytes : UPLOAD_INFLATED,
      held: freeze({ slot, lock, transfer, address }),
    })
  } catch (error) {
    for (const release of taken) release()
    throw error
  }
}
