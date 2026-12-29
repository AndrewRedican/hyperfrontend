import type { RunContext, ServiceDefinition } from '@hyperfrontend/server'
import type { IdentityDeps } from '@hyperfrontend/server/identity'
import type { ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import type { AuditLog, BlobStore, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { ArtifactHostEnvironment } from './environment'
import type { ArtifactHostSettings } from './settings'
import { statfsSync } from 'node:fs'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, defineService, guard, health, readiness, route, router, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import {
  bearerToken,
  createTokenVerifier,
  optionalIdentity,
  requireIdentity,
  requireRole,
  serviceKey,
} from '@hyperfrontend/server/identity'
import { openLines } from '@hyperfrontend/server/lines'
import { excludedClients, openShield, reportRefusals, tripwire } from '@hyperfrontend/server/shield'
import { createEgress } from './egress'
import { environmentShape } from './environment'
import { createTrust } from './identity/trust'
import { createLimits } from './limits'
import { readRoutes } from './reads/routes'
import { noteClient, withClient } from './request-event'
import { settingsProblems } from './settings-problems'
import { publishHandler } from './upload/publish'

/** The stores the service keeps everything in, and how they are closed. */
export interface ArtifactHostStores {
  /** The summaries, path documents, pointers and counts. */
  readonly metadata: MetadataStore
  /** The record of every publish and refusal. */
  readonly audit: AuditLog
  /** The spent records of workload tokens and the counts of the rate limits. */
  readonly keyValue: KeyValueStore
  /** The files, manifests and tarballs. */
  readonly blobs: BlobStore
  /** Closes the stores, after the listener has closed. */
  close(): Promise<void>
}

/** What the service takes from the process it runs in, so a spec can stand in for each. */
export interface ArtifactHostDeps {
  /** The structural settings: who may publish and read what, the tenants and their names, and the limits of a publish. */
  readonly settings: ArtifactHostSettings
  /** The service's clock, in milliseconds since the epoch: what stamps a release and what the counts are kept on. */
  readonly now: () => number
  /** Opens the stores in the directory the environment names, handed the runner's report function for what they report themselves. */
  readonly openStores: (directory: string, report: RunContext['report']) => ArtifactHostStores
  /** The bytes free on the volume of a directory; the file system's own count when omitted. */
  readonly freeBytes?: (directory: string) => number
  /** The clock and the HTTP function of the token verifier; the system clock and the kernel's own client when omitted. */
  readonly identity?: IdentityDeps
  /** The transport and the clock of the connection to the shield; the global `fetch` and the system clock when omitted. */
  readonly shield?: Omit<ShieldConnectionDeps, 'report'>
}

// note: The tenant the readiness probe asks the store under: a name of the service's own, which holds nothing.
const SERVICE_TENANT = 'artifact-host'

// note: The time a request other than a publish has to arrive, and the time a publish has: 16 MiB at 1.1 Mbit/s.
const REQUEST_TIMEOUT_MS = 15000
const PUBLISH_TIMEOUT_MS = 120000

/**
 * Reads the bytes free to the service on the volume of a directory.
 *
 * @param directory - A directory on the volume.
 * @returns The bytes an unprivileged writer may still use.
 */
function volumeFreeBytes(directory: string): number {
  const stats = statfsSync(directory)
  return stats.bavail * stats.bsize
}

/**
 * Define the artifact host: releases of npm package tarballs that a manifest lists file by file, published by a CI workload or a service key
 * a name's settings list, stored by the digests of their bytes, served by the release's digest, by name and version, and selected by range.
 *
 * Every read answers one 404 for what is missing, what is hidden and a caller who may not see it. A publish is checked before a byte of its
 * body is read, verified as npm would install it, and stored in an order every step of which is safe to repeat.
 *
 * The service is its own gateway: it notes the client's address on every request's line, refuses the clients the shield excludes, counts
 * each address's requests a minute and its bytes a day, holds its answers to a budget of bytes an hour, neither of which a publish with a
 * credential is ever refused for, and trips the wire on a scanner's path. The counts of bytes are kept in its store, so a deploy forgives none.
 *
 * The service opens its stores before it listens and closes them after its listener, so no request in flight meets a closed store.
 *
 * @param deps - See {@link ArtifactHostDeps}
 * @returns The service as the runner runs it
 *
 * @example Running the service on its SQLite stores
 * ```typescript
 * void runService(defineArtifactHost({ settings: config.immutable, now: dateNow, openStores }))
 * ```
 */
export function defineArtifactHost(deps: ArtifactHostDeps): ServiceDefinition<ArtifactHostEnvironment> {
  const { settings } = deps
  return defineService({
    environment: defineEnvironment(environmentShape(settings)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    lines: (values, { report }) => openLines(values.logs, { report }),
    start: async (values, context) => {
      const problems = settingsProblems(settings)
      if (problems.length > 0) {
        throw createTypeError(['Invalid artifact-host settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
      }
      const trust = createTrust(settings)
      const directory = values.data.ARTIFACT_HOST_DATA_DIR
      const stores = deps.openStores(directory, context.report)
      const limits = createLimits({
        store: stores.keyValue,
        publishes: settings.publishLimits,
        requestsPerMinute: values.limits.ARTIFACT_HOST_REQUESTS_PER_MINUTE,
        now: deps.now,
      })
      const keys = fromEntries(
        settings.keys.map(
          (key) => [key.name, { secret: values.keys[key.variable], tenant: key.tenant, roles: [key.role], scopes: null }] as const
        )
      )
      // why: an authenticator is built only for what the settings hold, and the kernel takes 1 to 8, so settings with neither refuse to start above
      const authenticators = [
        ...(settings.issuers.length > 0 ? [bearerToken(createTokenVerifier({ issuers: trust.issuers }, deps.identity))] : []),
        ...(settings.keys.length > 0
          ? [serviceKey({ realm: 'artifact-host', keys: keys as Parameters<typeof serviceKey>[0]['keys'] })]
          : []),
      ]
      // why: a build that holds only keys has no scheme to challenge with, so its 401 carries no WWW-Authenticate
      const publishers = requireIdentity(authenticators, { challenge: settings.issuers.length > 0 ? 'Bearer' : null })
      const readers = optionalIdentity(authenticators, { challenge: null })
      const publish = publishHandler({
        stores,
        trust,
        limits,
        now: deps.now,
        directory,
        freeBytes: deps.freeBytes ?? volumeFreeBytes,
      })
      const shield = openShield(
        { service: 'artifact-host', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY },
        { ...deps.shield, report: context.report }
      )
      const egress = createEgress(
        { bytesPerHour: values.limits.ARTIFACT_HOST_BYTES_PER_HOUR, addressBytesPerDay: values.limits.ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY },
        { store: stores.keyValue, now: deps.now, report: context.report }
      )
      await egress.load()
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: values.http.ARTIFACT_HOST_TRUSTED_PROXY_HOPS,
          requestTimeoutMs: REQUEST_TIMEOUT_MS,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await stores.metadata.get(SERVICE_TENANT, 'releases', 'ready')) === null } }),
            // why: the kernel puts no address on a request's event, and no gateway stands in front to note it
            noteClient(),
            excludedClients(shield),
            reportRefusals(shield, limits.requests),
            // why: an address past its bytes of the day is refused as one past its requests a minute is, and the shield is told of both
            reportRefusals(shield, egress.perAddress),
            // why: the service stands at the platform's edge under its own name, so it bounds the bytes its answers carry itself, as a gateway would for it; a path no route claims still falls through to the tripwire
            egress.budget(
              router({
                ...readRoutes({ metadata: stores.metadata, blobs: stores.blobs, trust, readers }),
                publish: route(
                  'PUT',
                  '/v1/:tenant/releases/:name/:version',
                  guard(chain(publishers.step, requireRole('releases:publish'), limits.perCredential), publish),
                  { requestTimeoutMs: PUBLISH_TIMEOUT_MS }
                ),
              })
            ),
            tripwire(shield),
          ],
        },
        { report: (event) => context.report(withClient(event)) }
      ).catch(async (error: unknown) => {
        await shield.close()
        await stores.close()
        throw error
      })
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await handle.close()
          // why: the bytes of the last second are written once no answer is in flight, and before the store closes
          await egress.flush()
          await shield.close()
          await stores.close()
        },
      }
    },
  })
}
