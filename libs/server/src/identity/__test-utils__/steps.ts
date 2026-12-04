import type { ServiceRequest, ServiceResponse, Step, StepContext, StepResult } from '../../service/contract'
import type { RecordingContext } from './requests'
import { runPipeline, settle } from '../../service/pipeline'
import { recordingContext } from './requests'

/** A step whose context layers a spec does not track: what a pipeline holds once its types have done their work. */
export type AnyStep = Step<object, object>

/** What a spec has the end of a pipeline do with the request and the context that reached it. */
export type Terminal = (request: ServiceRequest, context: StepContext<object>) => StepResult

/** What one request through a pipeline left behind. */
export interface Driven {
  /** The response the kernel's boundary resolved with: a thrown `HttpError` arrives rendered, as a client sees it. */
  readonly response: ServiceResponse
  /** The request's context, with every annotation and report. */
  readonly context: RecordingContext
  /** What the end of the pipeline found under `principal` each time it ran: a caller, `null`, or `undefined` for a context without the key. Empty when the request never got there. */
  readonly callers: unknown[]
}

/**
 * Sends one request through steps behind the boundary the listener puts around a pipeline, so a refusal a step throws is rendered and annotated exactly as in a running service.
 *
 * @param steps - The steps, outermost first.
 * @param request - The request to send.
 * @param terminal - What answers past the last step; a bare 200 when omitted.
 * @param context - The context to run with; a fresh recording one when omitted.
 * @returns The response, the context and every caller the terminal saw.
 *
 * @example Reading who a handler behind an identity step saw
 * ```typescript
 * const { response, callers, context } = await drive([callers.step], requestFor('GET', '/reports', { 'x-api-key': key }))
 * response.status // 200
 * callers // [the principal of the key]
 * context.annotations // [['auth', 'key']]
 * ```
 */
export async function drive(
  steps: readonly AnyStep[],
  request: ServiceRequest,
  terminal: Terminal = () => ({ status: 200, headers: {}, body: null }),
  context: RecordingContext = recordingContext()
): Promise<Driven> {
  const callers: unknown[] = []
  const response = await settle(
    () =>
      runPipeline(steps, request, context, (extended) => {
        callers.push((extended as Record<string, unknown>)['principal'])
        return terminal(request, extended)
      }),
    context
  )
  return { response, context, callers }
}

/**
 * Reads what a spec asserts on of a response: its status, its headers, its cookies and its body as text.
 *
 * @param response - A response as the boundary resolved it.
 * @returns The four, with an empty list for a response without cookies and an empty text for one without a buffered body.
 *
 * @example Comparing two refusals byte for byte
 * ```typescript
 * wire(missing.response) // { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, cookies: [], body: 'Not Found' }
 * ```
 */
export function wire(response: ServiceResponse): Record<string, unknown> {
  return {
    status: response.status,
    headers: { ...response.headers },
    cookies: [...(response.cookies ?? [])],
    body: Buffer.isBuffer(response.body) ? response.body.toString('utf8') : '',
  }
}
