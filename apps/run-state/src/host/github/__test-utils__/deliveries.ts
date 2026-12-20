import type { Answer, Running } from '../../../__test-utils__/run'
import { createHmac } from 'node:crypto'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { COMMIT, NOW, RUN_PAGES } from '../../../__test-utils__/documents'
import { TENANT, WEBHOOK_SECRET, WORKFLOWS } from '../../../__test-utils__/run'

/** The host's id of the specs' repository, as its deliveries write it. */
export const REPOSITORY_ID = 42

/**
 * Builds the `workflow_run` of a delivery: a run of the change workflow, queued at the clock, that checks change request 218.
 *
 * @param run - The run's id.
 * @param overrides - Members laid over the run's.
 * @returns The run, as the host describes it.
 */
export function workflowRun(run: number, overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: run,
    run_attempt: 1,
    head_sha: COMMIT,
    head_branch: 'count-reads',
    event: 'pull_request',
    path: WORKFLOWS[0],
    display_title: 'Count reads by address',
    html_url: `${RUN_PAGES}${run}`,
    run_started_at: createDate(NOW).toISOString(),
    triggering_actor: { login: 'octocat' },
    pull_requests: [{ number: 218, base: { repo: { id: REPOSITORY_ID } } }],
    ...overrides,
  }
}

/**
 * Builds the body of a `workflow_run` delivery.
 *
 * @param action - What happened to the run: `requested`, `in_progress` or `completed`.
 * @param run - The `workflow_run` the delivery carries.
 * @param repositoryId - The host's id of the repository the delivery names.
 * @returns The body.
 */
export function delivery(action: string, run: unknown, repositoryId: unknown = REPOSITORY_ID): Record<string, unknown> {
  return { action, workflow_run: run, repository: { id: repositoryId } }
}

/**
 * Signs a body as the host signs a delivery.
 *
 * @param body - The body's text.
 * @param secret - The webhook's secret.
 * @returns The value of the signature header.
 */
export function signatureOf(body: string, secret: string = WEBHOOK_SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

/**
 * Writes the headers the host sends a `workflow_run` delivery with.
 *
 * @param body - The body's text.
 * @returns The media type, the event and the signature under the specs' secret.
 */
export function deliveryHeaders(body: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-GitHub-Event': 'workflow_run', 'X-Hub-Signature-256': signatureOf(body) }
}

/** How a spec's delivery differs from a signed `workflow_run` to the specs' tenant. */
export interface DeliveryOptions {
  /** The event the host names. */
  readonly event?: string
  /** The value of the signature header, or null for none; the body's signature under the specs' secret when left out. */
  readonly signature?: string | null
  /** The tenant the path names. */
  readonly tenant?: string
}

/**
 * Delivers a body to the running service as the host would.
 *
 * @param service - The running service.
 * @param body - The body, written as JSON unless it is text already.
 * @param options - The event, the signature and the tenant.
 * @returns What the service answered.
 */
export function deliver(service: Running, body: unknown, options: DeliveryOptions = {}): Promise<Answer> {
  const text = typeof body === 'string' ? body : stringify(body)
  const signature = options.signature === undefined ? signatureOf(text) : options.signature
  return service.send('POST', `/v1/${options.tenant ?? TENANT}/hosts/github/events`, null, text, {
    'X-GitHub-Event': options.event ?? 'workflow_run',
    ...(signature === null ? {} : { 'X-Hub-Signature-256': signature }),
  })
}
