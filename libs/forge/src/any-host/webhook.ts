import type { WebhookBody, WebhookHeaders, WebhookKind, WebhookOptions } from '../webhook'
import { verifyForgeWebhook } from '../forge/webhook'
import { verifyForgejoWebhook } from '../forgejo/webhook'
import { verifyGithubWebhook } from '../github/webhook'
import { verifyGitlabWebhook } from '../gitlab/webhook'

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
