import type { WebhookBody, WebhookEventType, WebhookHeaders, WebhookKind, WebhookOptions, WebhookReading } from '../webhook'
import { forgeWebhookTypeOf, readForgeWebhook } from '../forge/event'
import { verifyForgeWebhook } from '../forge/webhook'
import { forgejoWebhookTypeOf, readForgejoWebhook } from '../forgejo/event'
import { verifyForgejoWebhook } from '../forgejo/webhook'
import { githubWebhookTypeOf, readGithubWebhook } from '../github/event'
import { verifyGithubWebhook } from '../github/webhook'
import { gitlabWebhookTypeOf, readGitlabWebhook } from '../gitlab/event'
import { verifyGitlabWebhook } from '../gitlab/webhook'
import { SIGNATURE_REFUSED } from '../signature/payload'

/**
 * Verifies a webhook delivery from whichever host sent it, by that host's own scheme: the verifier of GitHub, GitLab, Forgejo or Forge,
 * chosen by `kind`. It adds nothing of its own, and passes `options` to GitLab's alone. Runs wherever `crypto.subtle` exists.
 *
 * @param kind - The host that sent the delivery, as the receiver's settings name it.
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - The webhook's secret; for GitLab, its signing token with the `whsec_` prefix, or its secret token.
 * @param options - The clock and the tolerance a GitLab signing token's timestamp is held to.
 * @returns `true` only for a delivery the host's verifier accepts; `false` for anything else, a kind it does not know included.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example Refusing a delivery before its body is parsed, with the global fetch's Request
 * ```typescript
 * import { verifyWebhook } from '@hyperfrontend/forge/any-host'
 *
 * async function receive(request: Request, secret: string): Promise<Response> {
 *   const body = new Uint8Array(await request.arrayBuffer())
 *   if (!(await verifyWebhook('forgejo', request.headers, body, secret))) {
 *     return new Response(null, { status: 401 })
 *   }
 *   const event: unknown = JSON.parse(new TextDecoder().decode(body))
 *   return new Response(null, { status: event === null ? 400 : 204 })
 * }
 * ```
 */
export async function verifyWebhook(
  kind: WebhookKind,
  headers: WebhookHeaders,
  body: WebhookBody,
  secret: string,
  options?: WebhookOptions
): Promise<boolean> {
  switch (kind) {
    case 'github':
      return verifyGithubWebhook(headers, body, secret)
    case 'gitlab':
      return verifyGitlabWebhook(headers, body, secret, options)
    case 'forgejo':
      return verifyForgejoWebhook(headers, body, secret)
    case 'forge':
      return verifyForgeWebhook(headers, body, secret)
    default:
      // why: a caller without the types can pass any value
      return false
  }
}

/**
 * Tells what a delivery is about from the header its host names events in, synchronously and before its body is read: `ref` for a
 * branch or a tag, `run` for a run of a pipeline, `other` for anything else. It never says a delivery is genuine, since nothing signs the
 * header, so it only lets a receiver decline early; a request that claims a type the receiver acts on still costs a body read and an HMAC.
 *
 * @param kind - The host that sent the delivery, as the receiver's settings name it.
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @returns The type; `other` for a kind it does not know, and for a missing or a repeated header.
 *
 * @example Declining what a receiver does not act on before the body is read
 * ```typescript
 * import { webhookTypeOf } from '@hyperfrontend/forge/any-host'
 *
 * webhookTypeOf('github', { 'X-GitHub-Event': 'workflow_run' }) // => 'run'
 * webhookTypeOf('gitlab', { 'X-Gitlab-Event': 'Tag Push Hook' }) // => 'ref'
 * webhookTypeOf('forgejo', { 'X-Forgejo-Event-Type': 'workflow_job_failure' }) // => 'other'
 * ```
 */
export function webhookTypeOf(kind: WebhookKind, headers: WebhookHeaders): WebhookEventType {
  switch (kind) {
    case 'github':
      return githubWebhookTypeOf(headers)
    case 'gitlab':
      return gitlabWebhookTypeOf(headers)
    case 'forgejo':
      return forgejoWebhookTypeOf(headers)
    case 'forge':
      return forgeWebhookTypeOf(headers)
    default:
      // why: a caller without the types can pass any value
      return 'other'
  }
}

/**
 * Verifies a webhook delivery from whichever host sent it, then reads it into the same event on every host: a ref that changed, a run
 * that changed state, or anything else, whose body is not read. A receiver cannot read a delivery it has not verified. What the event
 * means comes from the body the verifier vouched for; the header only chooses which shape is checked, and must agree with the body.
 * It passes `options` to GitLab's reader alone, and adds no bound on size: bound the body before reading it.
 *
 * @param kind - The host that sent the delivery, as the receiver's settings name it.
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - The webhook's secret; for GitLab, its signing token with the `whsec_` prefix, or its secret token.
 * @param options - The clock and the tolerance a GitLab signing token's timestamp is held to.
 * @returns The event, or the problem: `signature` for a delivery the host's verifier refused or a kind it does not know, `body` for no
 * JSON object in UTF-8, `event` with the pointer of the first member that failed.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A failed run from whichever host the settings name
 * ```typescript
 * import type { WebhookKind } from '@hyperfrontend/forge'
 * import { readWebhook } from '@hyperfrontend/forge/any-host'
 *
 * async function receive(kind: WebhookKind, request: Request, secret: string): Promise<Response> {
 *   const reading = await readWebhook(kind, request.headers, new Uint8Array(await request.arrayBuffer()), secret)
 *   if (reading.problem === 'signature') return new Response(null, { status: 401 })
 *   if (reading.event === null) return new Response(reading.member ?? reading.problem, { status: 422 })
 *   if (reading.event.type === 'run' && reading.event.run.outcome === 'failure') {
 *     console.log(`${reading.event.repository.path}: run ${reading.event.run.id} failed`)
 *   }
 *   return new Response(null, { status: 204 })
 * }
 * ```
 */
export async function readWebhook(
  kind: WebhookKind,
  headers: WebhookHeaders,
  body: WebhookBody,
  secret: string,
  options?: WebhookOptions
): Promise<WebhookReading> {
  switch (kind) {
    case 'github':
      return readGithubWebhook(headers, body, secret)
    case 'gitlab':
      return readGitlabWebhook(headers, body, secret, options)
    case 'forgejo':
      return readForgejoWebhook(headers, body, secret)
    case 'forge':
      return readForgeWebhook(headers, body, secret)
    default:
      // why: a caller without the types can pass any value, and a kind no verifier knows verifies nothing
      return SIGNATURE_REFUSED
  }
}
