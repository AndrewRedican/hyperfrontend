/**
 * What a change request is opened with when the command line does not say: a title and a body
 * made of the commits the branch has and its base lacks, the oldest first and merges left out.
 *
 * @module change-requests/proposal
 */

import type { GitRead } from './git'

/** The title and the body a change request is opened with. */
export interface Proposal {
  /** The title. */
  readonly title: string
  /** The body, as Markdown. */
  readonly body: string
}

/** What a proposal is made from. */
export interface ProposalSource {
  /** The remote the branch was pushed to. */
  readonly remote: string
  /** The branch the change is proposed to. */
  readonly base: string
  /** The commit pushed. */
  readonly commit: string
  /** The title the command line gave, or null. */
  readonly title: string | null
  /** The body the command line gave, or null. */
  readonly body: string | null
}

/** One commit of the range. */
interface Entry {
  /** The first line of its message. */
  readonly subject: string
  /** The rest of its message, trimmed. */
  readonly body: string
}

/** What separates a commit's subject from its body in a listing. */
const FIELD = '\u001f'

/**
 * The commits the branch has and its base lacks, as far as this clone knows the base.
 *
 * @param git - Asks the repository
 * @param source - The remote, the base and the commit pushed
 * @returns The commits, the oldest first; the commit pushed alone where the clone holds no copy of the base
 */
function entriesOf(git: GitRead, source: ProposalSource): Entry[] {
  const tracking = `refs/remotes/${source.remote}/${source.base}`
  const range =
    git(['rev-parse', '--verify', '--quiet', tracking]) === ''
      ? ['--no-walk', source.commit]
      : ['--no-merges', '--reverse', `${tracking}..${source.commit}`]
  return git(['log', '-z', `--format=%s${FIELD}%b`, ...range])
    .split('\0')
    .filter((listed) => listed !== '')
    .map((listed) => {
      const [subject, body] = listed.split(FIELD) as [string, string]
      return { subject, body: body.trim() }
    })
}

/**
 * The title and body of a change request, the command line's where it gave them.
 *
 * @param git - Asks the repository
 * @param source - The remote, the base, the commit pushed, and what the command line gave
 * @returns The proposal, or null where the branch has no commit the base lacks
 *
 * @example A branch of two commits
 * ```typescript
 * proposalOf(gitReader(process.cwd()), { remote: 'origin', base: 'main', commit: 'HEAD', title: null, body: null })
 * // => { title: 'feat: add a login page', body: '- feat: add a login page\n- fix: keep the session' }
 * ```
 */
export function proposalOf(git: GitRead, source: ProposalSource): Proposal | null {
  const entries = entriesOf(git, source)
  const [oldest] = entries
  if (oldest === undefined) return null
  return {
    title: source.title ?? oldest.subject,
    body: source.body ?? (entries.length === 1 ? oldest.body : entries.map((entry) => `- ${entry.subject}`).join('\n')),
  }
}
