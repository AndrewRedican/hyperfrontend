/* lint-disable workspace/lib-require-jsdoc-example */
import type { BaseContext, ServiceResponse } from '@hyperfrontend/server'
import { freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isHttpError } from '@hyperfrontend/server'

// why: Git prints a refusal's text/plain body after `remote:`, so a caller who may not push learns why instead of a bare status text
const REASONS: Readonly<Record<string, string>> = /*#__PURE__*/ freeze({
  'scope-missing': 'This token has neither the git:read nor the git:write scope, so it cannot reach a repository.',
  forbidden:
    'You may read this repository but not push to it: a push needs a token with the git:write scope, and write access for its owner.',
  'mirror-read-only': 'This repository is a pull mirror and takes no pushes: push to the repository it mirrors.',
})

/**
 * Answers a refusal of the transport's that a Git client should explain: one line that says why, in place of the status text, with the
 * refusal's code annotated as the kernel would. Anything else is thrown on, for the kernel to answer.
 *
 * @param error - What the judge threw.
 * @param context - The request's context, which is annotated.
 * @returns The refusal, with its reason as the body.
 * @throws {unknown} The error itself, when it is no refusal with a reason.
 */
export function explainedRefusal(error: unknown, context: BaseContext): ServiceResponse {
  if (!isHttpError(error) || !hasOwn(REASONS, error.code)) throw error
  context.annotate('failure', error.code)
  return {
    status: error.status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    body: Buffer.from(`${REASONS[error.code] as string}\n`),
  }
}
