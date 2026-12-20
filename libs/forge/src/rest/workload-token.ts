/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostFetch } from '../host-environment'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { forgeError } from '../error'
import { readBody, TOO_LARGE } from './answer'
import { textOf } from './ci-run'
import { valueAt } from './record'

// note: How long the request for a token may take, its body included.
const REQUEST_TIMEOUT_MS = 30_000

/**
 * Builds the error of a token request the identity provider did not grant, with the message the pipeline has always written.
 *
 * @param url - The request's address, without the audience.
 * @param status - What the provider answered.
 * @returns The error: `limited` for 429, `refused` below 500, `unavailable` from 500.
 */
function refusalOf(url: string, status: number): Error {
  const kind = status === 429 ? 'limited' : status < 500 ? 'refused' : 'unavailable'
  return forgeError(kind, `GET ${url} answered ${status}`, { detail: `${status}` })
}

/**
 * Builds how a job asks its identity provider for a token, which only a job granted the permission can: the provider's address and
 * the bearer of the request come in two variables, named alike on every host that has them.
 *
 * @param variables - The job's variables.
 * @param fetch - How the request is sent.
 * @param host - The host's name, for a message.
 * @returns The asker, or null where the job holds no address or no bearer.
 */
export function workloadTokenOf(
  variables: Readonly<Record<string, string | undefined>>,
  fetch: HostFetch,
  host: string
): ((audience: string) => Promise<string>) | null {
  const url = textOf(variables['ACTIONS_ID_TOKEN_REQUEST_URL'])
  const bearer = textOf(variables['ACTIONS_ID_TOKEN_REQUEST_TOKEN'])
  if (url === null || bearer === null) return null
  return async (audience) => {
    let status: number
    let text: string | null
    try {
      const response = await fetch(`${url}&audience=${encodeURIComponent(audience)}`, {
        method: 'GET',
        headers: { accept: 'application/json', authorization: `Bearer ${bearer}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      status = response.status
      text = await readBody(response.body)
    } catch {
      // why: what a failed request says is not passed on, as with every other call of a host: it may quote what was sent
      throw forgeError('unavailable', `${host} did not answer the token request`, { detail: 'no-answer' })
    }
    if (text === null) throw forgeError('unavailable', `${host} answered the token request with more than is read`, { detail: TOO_LARGE })
    if (status < 200 || status >= 300) throw refusalOf(url, status)
    let value: unknown
    try {
      value = valueAt(parse(text), 'value')
    } catch {
      throw refusalOf(url, status)
    }
    if (typeof value !== 'string') throw refusalOf(url, status)
    return value
  }
}
