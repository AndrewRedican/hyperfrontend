/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { RepositorySettings } from '../registry/repositories'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { assign, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { jsonResponse } from '@hyperfrontend/server'
import { isBranchName } from '../registry/repositories'

/** A refusal of the owner's API's own: its status, its code and the part of the request at fault, never a value from it. */
export interface ApiRefusal extends Error {
  /** The status. */
  readonly status: number
  /** The code. */
  readonly code: string
  /** The member, parameter or path part at fault, or `null`. */
  readonly member: string | null
}

/** A page's bounds as a list route reads them. */
export interface PageQuery {
  /** The most records, 1 to 200. */
  readonly limit: number
  /** The cursor, or `undefined` from the start. */
  readonly cursor: string | undefined
}

// note: The largest body the owner's API reads.
const BODY_BYTES = 16384

// note: The bounds of a repository's push limit, and its default.
const LEAST_PUSH = 1048576
const MOST_PUSH = 2147483647
const DEFAULT_PUSH = 1073741824

/**
 * Builds a refusal of the API's own, to throw.
 *
 * @param status - The HTTP status it answers with.
 * @param code - The stable code the body carries.
 * @param member - The part of the request at fault, or `null`.
 * @returns The refusal, to throw.
 */
export function refusal(status: number, code: string, member: string | null = null): ApiRefusal {
  return assign(createError(code), { status, code, member }) as ApiRefusal
}

/**
 * Tells whether an error is a refusal of the API's own.
 *
 * @param error - Anything thrown.
 * @returns `true` for a refusal.
 */
export function isRefusal(error: unknown): error is ApiRefusal {
  return error instanceof Error && hasOwn(error, 'member')
}

/**
 * Answers the API's JSON: `schema` 1 and the members, never kept by a cache.
 *
 * @param status - The HTTP status.
 * @param members - The members beside `schema`.
 * @param headers - Headers the answer adds, such as `Retry-After`.
 * @returns The JSON response.
 */
export function apiAnswer(
  status: number,
  members: Readonly<Record<string, unknown>>,
  headers: Readonly<Record<string, string>> = {}
): ServiceResponse {
  return jsonResponse(status, { schema: 1, ...members }, { ...headers, 'Cache-Control': 'no-store' })
}

/**
 * Answers a refusal of the API's own.
 *
 * @param error - The refusal a handler threw.
 * @returns `{ schema: 1, code, member }` with its status.
 */
export function refusalAnswer(error: ApiRefusal): ServiceResponse {
  return apiAnswer(error.status, { code: error.code, member: error.member })
}

/**
 * Reads a body of JSON of at most 16,384 bytes as an object of the members named and no other.
 *
 * @param request - The request whose body is read.
 * @param allowed - The members the body may have.
 * @returns The body's members.
 */
export async function objectBody(request: ServiceRequest, allowed: readonly string[]): Promise<Readonly<Record<string, unknown>>> {
  const body = await request.body.json(BODY_BYTES)
  if (typeof body !== 'object' || body === null || isArray(body)) throw refusal(400, 'invalid', null)
  const unknown = keys(body).find((name) => !allowed.includes(name))
  if (unknown !== undefined) throw refusal(400, 'invalid', unknown)
  return body as Readonly<Record<string, unknown>>
}

/**
 * Reads the members of a repository an owner sets, each checked, from a body that may hold any of them.
 *
 * @param body - The body's members.
 * @returns The members given.
 */
export function repositoryChanges(body: Readonly<Record<string, unknown>>): Partial<RepositorySettings> {
  const { visibility, defaultBranch, description, pushLimitBytes, allowForcePush } = body
  if (visibility !== undefined && visibility !== 'public' && visibility !== 'private') throw refusal(400, 'invalid', 'visibility')
  if (defaultBranch !== undefined && (typeof defaultBranch !== 'string' || !isBranchName(defaultBranch)))
    throw refusal(400, 'invalid', 'defaultBranch')
  if (description !== undefined && description !== null && (typeof description !== 'string' || description.length > 280))
    throw refusal(400, 'invalid', 'description')
  if (
    pushLimitBytes !== undefined &&
    (!isSafeInteger(pushLimitBytes) || (pushLimitBytes as number) < LEAST_PUSH || (pushLimitBytes as number) > MOST_PUSH)
  ) {
    throw refusal(400, 'invalid', 'pushLimitBytes')
  }
  if (allowForcePush !== undefined && typeof allowForcePush !== 'boolean') throw refusal(400, 'invalid', 'allowForcePush')
  return {
    ...(visibility === undefined ? {} : { visibility }),
    ...(defaultBranch === undefined ? {} : { defaultBranch: defaultBranch as string }),
    ...(description === undefined ? {} : { description: description as string | null }),
    ...(pushLimitBytes === undefined ? {} : { pushLimitBytes: pushLimitBytes as number }),
    ...(allowForcePush === undefined ? {} : { allowForcePush }),
  } as Partial<RepositorySettings>
}

/**
 * Reads a new repository's settings: `visibility` and `defaultBranch` required, the rest their defaults when omitted.
 *
 * @param body - The body's members.
 * @returns The settings.
 */
export function newRepository(body: Readonly<Record<string, unknown>>): RepositorySettings {
  const changes = repositoryChanges(body)
  if (changes.visibility === undefined) throw refusal(400, 'invalid', 'visibility')
  if (changes.defaultBranch === undefined) throw refusal(400, 'invalid', 'defaultBranch')
  return {
    visibility: changes.visibility,
    defaultBranch: changes.defaultBranch,
    description: changes.description ?? null,
    pushLimitBytes: changes.pushLimitBytes ?? DEFAULT_PUSH,
    allowForcePush: changes.allowForcePush ?? false,
  }
}

/**
 * Reads a page's bounds from the query: `limit` 1 to 200, 50 when omitted, and the cursor.
 *
 * @param request - The request whose query is read.
 * @param cursor - The cursor's parameter: `after` or `before`.
 * @returns The limit and the cursor, or `undefined` for none.
 */
export function pageQuery(request: ServiceRequest, cursor: 'after' | 'before'): PageQuery {
  const raw = request.query.get('limit')
  const limit = raw === null ? 50 : /^[1-9][0-9]{0,2}$/.test(raw) ? Number(raw) : 0
  if (limit < 1 || limit > 200) throw refusal(400, 'invalid', 'limit')
  return { limit, cursor: request.query.get(cursor) ?? undefined }
}
