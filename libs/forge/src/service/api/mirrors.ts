import type { ServiceRequest } from '@hyperfrontend/server'
import type { MetadataDocument } from '@hyperfrontend/server/store'
import type { MirrorStateDocument } from '../mirror/state'
import type { MirrorSetting, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { ApiHandler } from './registry'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { actorOf, AUDIT } from '../audit'
import { wakeMirrorPush } from '../mirror/push'
import { mirrorUrlProblem } from '../mirror/remote'
import { forgetMirrorState, readMirrorState, resetMirrorState } from '../mirror/state'
import { apiAnswer, objectBody, refusal } from './bodies'

/** A mirror's state as the owner's API answers it: the stored document without its schema. */
type StateAnswer = Omit<MirrorStateDocument, 'schema'>

/**
 * Builds the handlers of the owner's API for a repository's mirror: read it with its state, set it, remove it. A mirror's URL is held to
 * the origins the settings list as outbound and to the form Git and a URL parser read alike, and its credential to a name of the
 * settings whose one origin is the URL's; the credential's value is the environment's and is never read here. Setting a mirror to
 * another remote or another direction starts its state over, and setting a push mirror asks for a reconciliation at once.
 *
 * @param runtime - The running instance.
 * @param registry - The registry the handlers read and write.
 * @returns The handlers, by route name.
 *
 * @example The mirror routes beside the registry's
 * ```typescript
 * const routes = apiRoutes(runtime, identity, limits, { ...registryHandlers(runtime, registry, extras), ...mirrorHandlers(runtime, registry) })
 * ```
 */
export function mirrorHandlers(runtime: ForgeRuntime, registry: Registry): Readonly<Record<string, ApiHandler>> {
  const { tenant, settings } = runtime
  const states = { runtime, collections: registry.collections }
  const existing = async (request: ServiceRequest<Readonly<Record<string, string>>>): Promise<MetadataDocument<RepositoryRecord>> => {
    const found = await registry.find(request.params['ns'] as string, request.params['name'] as string)
    if (found === null) throw refusal(404, 'not-found')
    return found
  }
  const stateOf = async (id: string): Promise<StateAnswer> => {
    const { state } = await readMirrorState(states, id)
    return {
      lastMirrored: state.lastMirrored,
      diverged: state.diverged,
      divergedCount: state.divergedCount,
      extra: state.extra,
      extraCount: state.extraCount,
      lastAttemptAt: state.lastAttemptAt,
      lastSuccessAt: state.lastSuccessAt,
      lastError: state.lastError,
    }
  }
  return freeze<Readonly<Record<string, ApiHandler>>>({
    readMirror: async (request) => {
      const { id, mirror } = (await existing(request)).value
      return apiAnswer(200, { mirror, state: mirror === null ? null : await stateOf(id) })
    },
    putMirror: async (request, { principal }) => {
      const found = await existing(request)
      const { direction, url, credential } = await objectBody(request, ['direction', 'url', 'credential'])
      if (direction !== 'pull' && direction !== 'push') throw refusal(400, 'invalid', 'direction')
      const problem = mirrorUrlProblem(url, settings.outbound)
      if (problem !== null) throw refusal(400, problem, 'url')
      const named = settings.credentials.find((entry) => entry.name === credential)
      if (credential !== null && named === undefined) throw refusal(400, 'invalid', 'credential')
      // why: a credential is sent to its one origin alone, so a mirror elsewhere would be reached without it
      if (named !== undefined && named.origin !== createURL(url as string).origin) throw refusal(400, 'credential-origin', 'credential')
      const mirror: MirrorSetting = { direction, url: url as string, credential: named?.name ?? null }
      const before = found.value.mirror
      const record = await registry.repositories.setMirror(found.value, mirror, found.version)
      // why: what the state says of one remote, or of the other direction, says nothing of this mirror
      if (before?.url !== mirror.url || before.direction !== mirror.direction) await resetMirrorState(states, record.id)
      await runtime.stores.audit.append(tenant, AUDIT.mirror('mirror.put', actorOf(principal), record.id, direction, mirror.url))
      if (direction === 'push') await wakeMirrorPush(runtime, registry.jobs, record)
      return apiAnswer(200, { mirror, state: await stateOf(record.id) })
    },
    deleteMirror: async (request, { principal }) => {
      const found = await existing(request)
      const { id, mirror } = found.value
      if (mirror !== null) {
        await registry.repositories.setMirror(found.value, null, found.version)
        await forgetMirrorState(states, id)
        await runtime.stores.audit.append(tenant, AUDIT.mirror('mirror.delete', actorOf(principal), id, mirror.direction, mirror.url))
      }
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
  })
}
