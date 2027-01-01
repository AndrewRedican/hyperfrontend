/**
 * The words and destinations of the Forge product page that are not the
 * product model's: what the host does, what it leaves out, and the remotes its
 * link example is computed for. Each claim was checked against
 * `libs/forge/README.md`, the service manual and `apps/forge` on 1 January 2027.
 *
 * @module components/products/forge/forge-content
 */

/** One thing the host does, as the anatomy figure draws it. */
export interface ForgeDuty {
  /** Who or what it meets, in two or three words */
  title: string
  /** What it does for them, in one sentence */
  detail: string
  /** Which glyph the figure draws beside it */
  glyph: ForgeGlyph
}

/** The glyphs the Forge page draws. */
export type ForgeGlyph = 'terminal' | 'page' | 'key' | 'mirror' | 'archive' | 'signal'

/** What comes in to the one process: the people and clients it serves. */
export const SERVES: readonly ForgeDuty[] = [
  { title: 'Git clients', detail: 'Clone, fetch and push over HTTP with any Git client.', glyph: 'terminal' },
  {
    title: 'Readers',
    detail: 'Every file, commit and comparison as a page, read to understand, to find a file or to follow a change.',
    glyph: 'page',
  },
  {
    title: 'People you let in',
    detail:
      'Public or private repositories, collaborators who read or write, sign-in through a provider such as Google, and tokens with a scope and an end date.',
    glyph: 'key',
  },
]

/** What goes out from it: the copies it keeps and the news it sends. */
export const SENDS: readonly ForgeDuty[] = [
  {
    title: 'Mirrors',
    detail: 'Follow a repository hosted elsewhere, or push yours on after every push, retried while the other host is down.',
    glyph: 'mirror',
  },
  {
    title: 'Backups',
    detail:
      'Every repository and the database on a schedule, to a directory or an S3-compatible store, each object checked before a restore uses it.',
    glyph: 'archive',
  },
  { title: 'Webhooks', detail: 'A signed delivery for each push, verified and read by one call on the receiving side.', glyph: 'signal' },
]

/** One reason to care, before how it works. */
export interface ForgeReason {
  /** The benefit, as a heading */
  title: string
  /** Why it holds, in at most two sentences */
  body: string
}

/** Why a developer would run Forge, benefit first. */
export const REASONS: readonly ForgeReason[] = [
  {
    title: 'Keep a copy nobody else can lock',
    body: 'Your only complete copy is often on a host somebody else runs, where an outage, a locked account or a change of terms stops your work. Forge serves another from your own disk.',
  },
  {
    title: 'Start beside what you have',
    body: 'Nothing moves on the first day: let Forge follow your GitHub repository and you have a copy that is served, backed up and current. Push to it instead when you are ready.',
  },
  {
    title: 'Change hosts without rewriting tools',
    body: 'Links, pull requests, releases and webhooks go through one interface on GitHub, GitLab and Forgejo. Moving a repository changes a remote, not your release scripts.',
  },
]

/** One thing the host does not do, and what a reader does instead. */
export interface ForgeOmission {
  /** What it leaves out */
  what: string
  /** What that means for the reader */
  instead: string
}

/** What the host is not, said plainly so nobody adopts it for the wrong job. */
export const LEAVES_OUT: readonly ForgeOmission[] = [
  {
    what: 'Issues, code review and CI.',
    instead:
      'A team that reviews on GitHub keeps reviewing there, on the mirror. For all of it on your own server, GitLab or Forgejo are built for that.',
  },
  { what: 'SSH.', instead: 'Git goes over HTTP, with a token as the password.' },
  { what: 'Replicas.', instead: 'One instance is one process on one Linux disk.' },
  { what: 'HTTPS of its own.', instead: 'A public instance stands behind Caddy, nginx or your platform’s edge.' },
  {
    what: 'Encrypted backups.',
    instead: 'Whoever reads the backup store reads every private repository, so guard it as you guard the disk.',
  },
]

/**
 * Remotes the link example is computed for, one per kind of answer: three
 * hosts with a pull request page, and one whose pull request address nobody
 * has confirmed, which answers null.
 */
export const EXAMPLE_REMOTES: readonly string[] = [
  'git@github.com:acme/app.git',
  'git@gitlab.com:acme/app.git',
  'https://codeberg.org/acme/app.git',
  'https://bitbucket.org/acme/app.git',
]

/** The change request the link example writes an address for. */
export const EXAMPLE_CHANGE_REQUEST = '42'

/**
 * The package overview's section a reader tries Forge with: an instance on
 * their own machine, a token, a repository and a push, with no server, domain
 * or sign-in provider. Its steps were run against the source on 1 January 2027.
 */
export const TRY_IT_ANCHOR = 'host-a-repository'
