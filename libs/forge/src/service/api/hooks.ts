import type { ServiceRequest } from '@hyperfrontend/server'
import type { MetadataDocument } from '@hyperfrontend/server/store'
import type { HookRecord, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { ApiHandler } from './registry'
import { randomBytes } from 'node:crypto'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { actorOf, AUDIT } from '../audit'
import { hookUrlProblem } from '../hooks/url'
import { apiAnswer, objectBody, refusal } from './bodies'

/** A hook as the owner's API answers it: its record and its id, with its secret by name and never by value. */
interface HookAnswer {
  /** The hook's id. */
  readonly id: string
  /** Where deliveries go. */
  readonly url: string
  /** `push`, `tag` or both. */
  readonly events: readonly string[]
  /** The name of its secret in the settings. */
  readonly secret: string
  /** When it was made. */
  readonly createdAt: number
}

const HOOK_ID = /^[0-9a-f]{32}$/

// note: The events a hook may ask for: a changed branch, a changed tag.
const EVENTS: readonly string[] = /*#__PURE__*/ freeze(['push', 'tag'])

/**
 * Describes a hook for an answer.
 *
 * @param id - The hook's id.
 * @param record - The hook's record.
 * @returns The members an answer carries.
 */
function answerOf(id: string, record: HookRecord): HookAnswer {
  return { id, url: record.url, events: record.events, secret: record.secret, createdAt: record.createdAt }
}

/**
 * Builds the handlers of the owner's API for a repository's hooks: list them, make one, remove one. A new hook's URL is held to the
 * origins the settings list as outbound, its events to `push` and `tag`, and its secret to a name of the settings; the secret's value is
 * the environment's and is never read here.
 *
 * @param runtime - The running instance.
 * @param registry - The registry the handlers read and write.
 * @returns The handlers, by route name.
 *
 * @example The hook routes beside the registry's
 * ```typescript
 * const routes = apiRoutes(runtime, identity, limits, { ...registryHandlers(runtime, registry, extras), ...hookHandlers(runtime, registry) })
 * ```
 */
export function hookHandlers(runtime: ForgeRuntime, registry: Registry): Readonly<Record<string, ApiHandler>> {
  const { tenant, settings } = runtime
  const { hooks } = registry.collections
  const existing = async (request: ServiceRequest<Readonly<Record<string, string>>>): Promise<MetadataDocument<RepositoryRecord>> => {
    const found = await registry.find(request.params['ns'] as string, request.params['name'] as string)
    if (found === null) throw refusal(404, 'not-found')
    return found
  }
  return freeze<Readonly<Record<string, ApiHandler>>>({
    listHooks: async (request) => {
      const { id } = (await existing(request)).value
      const page = await hooks.list(tenant, { prefix: `${id}/`, limit: 200 })
      return apiAnswer(200, { hooks: page.data.map((entry) => answerOf(entry.id.slice(id.length + 1), entry.value)) })
    },
    createHook: async (request, { principal }) => {
      const { id } = (await existing(request)).value
      const { url, events, secret } = await objectBody(request, ['url', 'events', 'secret'])
      const problem = hookUrlProblem(url, settings.outbound)
      if (problem !== null) throw refusal(400, problem, 'url')
      if (
        !isArray(events) ||
        events.length === 0 ||
        createSet(events).size !== events.length ||
        !events.every((event) => EVENTS.includes(event as string))
      ) {
        throw refusal(400, 'invalid', 'events')
      }
      if (!settings.hookSecrets.some((entry) => entry.name === secret)) throw refusal(400, 'invalid', 'secret')
      // why: a repository holds at most 100 hooks, the largest the limit may be set to, so one page counts them all
      if ((await hooks.list(tenant, { prefix: `${id}/`, limit: 200 })).data.length >= runtime.limits.hooks) {
        throw refusal(409, 'too-many-hooks')
      }
      const hook = randomBytes(16).toString('hex')
      const record: HookRecord = {
        schema: 1,
        url: url as string,
        events: events as readonly string[],
        secret: secret as string,
        createdAt: runtime.now(),
      }
      await hooks.put(tenant, `${id}/${hook}`, record, null)
      await runtime.stores.audit.append(tenant, AUDIT.hook('hook.create', actorOf(principal), id, hook, record.url))
      return apiAnswer(201, { hook: answerOf(hook, record) })
    },
    deleteHook: async (request, { principal }) => {
      const { id } = (await existing(request)).value
      const hook = request.params['id'] as string
      const found = HOOK_ID.test(hook) ? await hooks.get(tenant, `${id}/${hook}`) : null
      if (found !== null) {
        await hooks.delete(tenant, found.id, found.version)
        await runtime.stores.audit.append(tenant, AUDIT.hook('hook.delete', actorOf(principal), id, hook, found.value.url))
      }
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
  })
}
