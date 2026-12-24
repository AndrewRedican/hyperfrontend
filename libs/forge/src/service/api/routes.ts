/* lint-disable workspace/lib-require-jsdoc-example */
import type { Method, Route, Step } from '@hyperfrontend/server'
import type { Identified, IdentityStep } from '@hyperfrontend/server/identity'
import type { ForgeLimits } from '../limits'
import type { ForgeRuntime } from '../runtime'
import type { ApiHandler } from './registry'
import { freeze, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, guard, isHttpError, route } from '@hyperfrontend/server'
import { ambientOrigin, requireScope } from '@hyperfrontend/server/identity'
import { requireLease } from '../instance'
import { requireOwner } from '../registry/access'
import { apiAnswer, isRefusal, refusalAnswer } from './bodies'

// note: Every route of the owner's API: its method and its path below the prefix, by the handler's name.
const ROUTES: Readonly<Record<string, readonly [Method, string]>> = /*#__PURE__*/ freeze({
  status: ['GET', '/status'],
  listRepositories: ['GET', '/repositories'],
  createRepository: ['PUT', '/repositories/:ns/:name'],
  updateRepository: ['PATCH', '/repositories/:ns/:name'],
  deleteRepository: ['DELETE', '/repositories/:ns/:name'],
  listProfiles: ['GET', '/profiles'],
  deleteProfile: ['DELETE', '/profiles/:id'],
  listCollaborators: ['GET', '/repositories/:ns/:name/collaborators'],
  putCollaborator: ['PUT', '/repositories/:ns/:name/collaborators/:profile'],
  deleteCollaborator: ['DELETE', '/repositories/:ns/:name/collaborators/:profile'],
  listHooks: ['GET', '/repositories/:ns/:name/hooks'],
  createHook: ['POST', '/repositories/:ns/:name/hooks'],
  deleteHook: ['DELETE', '/repositories/:ns/:name/hooks/:id'],
  readMirror: ['GET', '/repositories/:ns/:name/mirror'],
  putMirror: ['PUT', '/repositories/:ns/:name/mirror'],
  deleteMirror: ['DELETE', '/repositories/:ns/:name/mirror'],
  listTokens: ['GET', '/tokens'],
  revokeToken: ['DELETE', '/tokens/:id'],
  readAudit: ['GET', '/audit'],
  listBackups: ['GET', '/backups'],
  runBackup: ['POST', '/backups'],
})

/**
 * Composes the owner's API: each route behind its identity (a session, or a Bearer token of the instance's prefix), the session's origin
 * check, the owners, the `admin` scope and the caller limit, a write behind the lease too; a refusal of the API's own answered as JSON.
 *
 * @param runtime - The running instance.
 * @param identity - The API's identity step.
 * @param limits - The rate limits.
 * @param handlers - The handlers, by name: those of `ROUTES` that a part provides.
 * @returns The routes, by name, under `/-/api/v0`.
 */
export function apiRoutes(
  runtime: ForgeRuntime,
  identity: IdentityStep<Identified>,
  limits: ForgeLimits,
  handlers: Readonly<Record<string, ApiHandler>>
): Readonly<Record<string, Route>> {
  const checks = chain(
    chain(identity.step, ambientOrigin([runtime.values.http.FORGE_ORIGIN])),
    requireOwner(runtime.settings),
    requireScope('admin'),
    limits.caller as Step<Identified>
  )
  const writes = chain(checks, requireLease(runtime.lease))
  return fromEntries(
    keys(handlers).map((name) => {
      const [method, path] = ROUTES[name] as readonly [Method, string]
      const handler = handlers[name] as ApiHandler
      const answered: ApiHandler = async (request, context) => {
        try {
          return await handler(request, context)
        } catch (error) {
          if (isRefusal(error)) return refusalAnswer(error)
          // why: a refusal the registry throws as the kernel's failure is the handler's own all the same, and is answered in the API's shape with its headers
          if (isHttpError(error) && error.status < 500) return apiAnswer(error.status, { code: error.code, member: null }, error.headers)
          throw error
        }
      }
      return [`api.${name}`, route(method, `/-/api/v0${path}`, guard(method === 'GET' ? checks : writes, answered))] as const
    })
  )
}
