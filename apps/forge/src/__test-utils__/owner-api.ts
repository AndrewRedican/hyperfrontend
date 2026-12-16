import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** An answer of the owner's API. */
export interface ApiAnswer {
  /** The status. */
  readonly status: number
  /** The body, parsed as JSON; `null` for an empty one. */
  readonly body: Record<string, unknown> | null
}

/** Calls the owner's API of one instance with one token. */
export type OwnerApi = (method: string, path: string, body?: object) => Promise<ApiAnswer>

/**
 * Builds the client of an instance's owner API.
 *
 * @param origin - The instance's origin.
 * @param token - An owner's token with the `admin` scope.
 * @returns A function that sends one request and answers its status and its body.
 */
export function ownerApi(origin: string, token: string): OwnerApi {
  return async (method, path, body) => {
    const response = await fetch(`${origin}/-/api/v0${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: stringify(body) }),
    })
    const text = await response.text()
    return { status: response.status, body: text === '' ? null : (parse(text) as Record<string, unknown>) }
  }
}
