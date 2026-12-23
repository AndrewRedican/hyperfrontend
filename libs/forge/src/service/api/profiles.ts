/* lint-disable workspace/lib-require-jsdoc-example */
import type { Sessions } from '@hyperfrontend/server/identity'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { ApiHandler } from './registry'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { actorOf } from '../audit'
import { deleteProfile } from '../registry/profiles'
import { refusal } from './bodies'

const PROFILE_ID = /^[0-9a-f]{32}$/

/**
 * Builds the owner's deletion of a profile: its person's sessions, tokens and collaborations, then the profile, each audited. An owner
 * the settings list is refused until the settings no longer list them, and a profile written beside the deletion is kept, for a repeat to
 * finish.
 *
 * @param runtime - The running instance.
 * @param registry - The registry whose profiles, tokens and collaborations go.
 * @param sessions - The sessions, whose revocation ends the person's.
 * @returns The handler, by route name.
 */
export function profileHandlers(
  runtime: ForgeRuntime,
  registry: Registry,
  sessions: Pick<Sessions, 'revoke'>
): Readonly<Record<string, ApiHandler>> {
  const { tenant, settings } = runtime
  return freeze<Readonly<Record<string, ApiHandler>>>({
    deleteProfile: async (request, context) => {
      const id = request.params['id'] as string
      if (!PROFILE_ID.test(id)) throw refusal(400, 'invalid', 'id')
      const outcome = await deleteProfile(
        { collections: registry.collections, tenant, settings, audit: runtime.stores.audit, sessions, now: runtime.now },
        id,
        actorOf(context.principal),
        'api',
        context
      )
      if (outcome === 'not-found') throw refusal(404, 'not-found')
      if (outcome === 'owner') throw refusal(409, 'profile-owner')
      if (outcome === 'changed') throw refusal(409, 'profile-changed')
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
  })
}
