/**
 * The change-request half of `hf push`: after the push succeeded, the change request of the
 * branch it pushed is found, or opened with a title and a body made of its commits. Each end is
 * one line; every line after a failure starts with what already happened, since the push did.
 *
 * @module change-requests/push
 */

import type { ChangeRequestSettings } from '../git-hooks/config'
import type { PushFlags } from './flags'
import type { GitRead } from './git'
import type { CredentialSource } from './host'
import { isForgeError } from '@hyperfrontend/forge'
import { refusal } from '../runner/refusal'
import { pushRemoteOf } from './git'
import { changeRequestsAt } from './host'
import { proposalOf } from './proposal'
import { pushTarget } from './target'

/** What the change-request half of a push is given. */
export interface PushedContext {
  /** The flags of `hf push` and the arguments `git push` was given. */
  readonly flags: PushFlags
  /** The settings of `hooks.config.ts`, if it has any. */
  readonly settings: ChangeRequestSettings | undefined
  /** Asks the repository. */
  readonly git: GitRead
  /** The environment variables, by name. */
  readonly variables: Readonly<Record<string, string | undefined>>
  /** Asks Git's credential helper. */
  readonly credential: CredentialSource
  /** Writes one line. */
  readonly say: (line: string) => void
}

/** What starts every line after the push succeeded and nothing was opened. */
const PUSHED = 'hf push: pushed; '

/**
 * The line of a call on the host that failed.
 *
 * @param error - What the call rejected with
 * @returns What follows the start of the line
 *
 * @example A host that refused the token
 * ```typescript
 * failureOf(forgeError('refused', 'GitHub answered 401 to POST /pulls: Bad credentials', { detail: '401' }))
 * // => 'the host refused to open the change request: GitHub answered 401 to POST /pulls: Bad credentials'
 * ```
 */
export function failureOf(error: unknown): string {
  if (!isForgeError(error)) return `could not open the change request: ${error instanceof Error ? error.message : String(error)}`
  if (error.kind === 'refused') return `the host refused to open the change request: ${error.message}`
  return `the host did not answer (${error.detail ?? error.kind}); run hf push again to open it`
}

/**
 * Answers whether a push opens a change request: the flag when one was given, else the settings, and no when neither says.
 * Run before the push steps, so a flag that would open nothing is refused before a step commits.
 *
 * @param flags - The flags of `hf push`
 * @param settings - The settings of `hooks.config.ts`, if it has any
 * @returns True when the push opens a change request
 * @throws {Error} A refusal for `--base`, `--title` or `--body-file` on a push that opens nothing
 *
 * @example A repository that has not turned opening on
 * ```typescript
 * opensChangeRequest(readPushFlags(['--change-request']), undefined) // => true
 * opensChangeRequest(readPushFlags([]), undefined) // => false
 * opensChangeRequest(readPushFlags(['--title=Add a login page']), undefined) // throws: --title opens nothing by itself
 * ```
 */
export function opensChangeRequest(flags: PushFlags, settings: ChangeRequestSettings | undefined): boolean {
  const opens = flags.open ?? settings?.open === true
  const named = [flags.base === null ? null : '--base', flags.title === null ? null : '--title', flags.body === null ? null : '--body-file']
  const given = named.find((flag) => flag !== null)
  if (!opens && given !== undefined) {
    throw refusal(`${given} opens nothing by itself: add --change-request, or set changeRequests.open to true in hooks.config.ts`)
  }
  return opens
}

/**
 * Finds or opens the change request of the branch a push sent, once the push succeeded.
 *
 * @param context - The flags, the settings, the repository, the variables, the credential helper and the sink
 * @returns The exit code: 1 when a change request could not be found or opened, else 0
 *
 * @example After `hf push -u origin feature/login`
 * ```typescript
 * const git = gitReader(process.cwd())
 * await openAfterPush({
 *   flags: readPushFlags(['--change-request', '-u', 'origin', 'feature/login']),
 *   settings: undefined,
 *   git,
 *   variables: process.env,
 *   credential: (origin) => credentialOf(process.cwd(), origin),
 *   say: (line) => process.stderr.write(`${line}\n`),
 * })
 * // => 0, after the line hf push: change request https://github.com/acme/app/pull/42
 * ```
 */
export async function openAfterPush(context: PushedContext): Promise<number> {
  const { flags, settings, git, say } = context
  const target = opensChangeRequest(flags, settings) ? pushTarget(flags.rest, git) : null
  if (target === null) return 0
  const { branch } = target
  const skipped = (reason: string): number => {
    say(`${PUSHED}no change request: ${reason}`)
    return 0
  }
  const remote = target.remote ?? pushRemoteOf(git, branch)
  if (remote === null) return skipped(`the branch has no push remote; push with hf push -u <remote> ${branch}`)
  // why: a push refspec of the remote's own can send the branch under another name, so the branch the host holds is not known
  if (git(['config', '--get-all', `remote.${remote}.push`]) !== '') return 0
  const base = flags.base ?? git(['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]).slice(remote.length + 1)
  if (base === '') return skipped(`name the base with --base=<branch>, or run git remote set-head ${remote} --auto`)
  if (base === branch) return 0
  const commit = git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`])
  const reach = { hosts: settings?.hosts, variables: context.variables, credential: context.credential }
  const { value: changes, reason } = await changeRequestsAt(git(['remote', 'get-url', '--push', remote]), reach)
  if (changes === null) return skipped(reason)
  try {
    const found = await changes.find(branch, base)
    if (found !== null) {
      say(`hf push: change request ${found.url} (already open)`)
      return 0
    }
    const proposal = proposalOf(git, { remote, base, commit, title: flags.title, body: flags.body })
    if (proposal === null) return skipped(`${branch} has no commit that ${base} lacks`)
    say(`hf push: change request ${(await changes.open({ headBranch: branch, baseBranch: base, ...proposal })).url}`)
    return 0
  } catch (error) {
    say(`${PUSHED}${failureOf(error)}`)
    return 1
  }
}
