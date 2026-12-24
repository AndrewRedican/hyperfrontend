import type { RepositoryRecord } from '../../registry/documents'
import type { RefTip } from '../git'
import type { Stance } from '../prefs'
import type { MirrorStanding, Provenance } from '../provenance'
import type { RepositoryNames } from './parts'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { preferAddress, STANCES } from '../prefs'
import { addressOf, timeOf, when } from './parts'

/** What stands under the line at the top on every page of a repository's files. */
export interface StripView {
  /** The repository as its pages name it. */
  readonly names: RepositoryNames
  /** The repository's record. */
  readonly record: RepositoryRecord
  /** Where its content comes from. */
  readonly provenance: Provenance
  /** The newest tag, or `null` for a repository without one or a page that did not read the refs. */
  readonly latest: RefTip | null
  /** The stance the page is written in, or `null` for a page no stance changes, as that of a repository without a commit. */
  readonly stance: Stance | null
  /** The page's own path and query, which a change of stance returns to. */
  readonly here: string
  /** The address the repository is cloned from. */
  readonly clone: string
  /** The present, in milliseconds. */
  readonly now: number
}

const STANCE_SAYS: Readonly<Record<Stance, readonly [string, string]>> = /*#__PURE__*/ freeze({
  read: ['Read', 'Understand what this is'],
  inspect: ['Inspect', 'Find and read code'],
  trace: ['Trace', 'Follow what is happening'],
})

const STANDING_SAYS: Readonly<Record<MirrorStanding, readonly [string, string]>> = /*#__PURE__*/ freeze({
  steady: ['', ''],
  waiting: ['', 'not run yet'],
  stale: ['warn', 'behind'],
  failing: ['fail', 'the last run failed'],
  diverged: ['warn', 'some refs differ there'],
  paused: ['warn', 'paused'],
})

/**
 * Writes where a repository's content comes from: a few words that open to what is known. A visitor is told the other side's host,
 * never its address, a credential or what its Git said.
 *
 * @param view - The strip.
 * @returns A disclosure.
 */
function originOf(view: StripView): string {
  const { provenance, record } = view
  const host = escapeHtml(provenance.host ?? 'another host')
  const [tone, standing] = STANDING_SAYS[provenance.standing]
  const fresh = provenance.lastSuccessAt === null ? '' : timeOf(floor(provenance.lastSuccessAt / 1000), view.now)
  const words =
    provenance.kind === 'native'
      ? `${icon('native')}Hosted here`
      : `${icon('mirror')}${provenance.kind === 'pull' ? 'Mirror of' : 'Pushes to'} ${host}${standing === '' ? (fresh === '' ? '' : ` · ${fresh}`) : ` · ${standing}`}`
  const known: readonly (readonly [string, string])[] = [
    ['Authoritative', provenance.kind === 'pull' ? host : 'This instance'],
    ...(provenance.kind === 'native'
      ? []
      : ([
          ['Direction', provenance.kind === 'pull' ? `Pulled from ${host} on a schedule` : `Pushed to ${host} after each push here`],
          ['Last success', provenance.lastSuccessAt === null ? 'None yet' : when(floor(provenance.lastSuccessAt / 1000))],
        ] as const)),
    ['Trunk', `<code>${escapeHtml(record.defaultBranch)}</code>`],
    [
      'Visibility',
      record.visibility === 'public' ? 'Public: anyone may read and clone it' : 'Private: only those it is shared with may see it',
    ],
  ]
  return `<details class="origin${tone === '' ? '' : ` ${tone}`}"><summary>${words}</summary><dl class="known">${known.map(([term, said]) => `<dt>${term}</dt><dd>${said}</dd>`).join('')}</dl></details>`
}

/**
 * Writes the strip of a repository: whether it is public, where it comes from, its trunk and its newest tag on one side; the three
 * stances, on a page they change, and the way to clone it on the other.
 *
 * @param view - What the strip says.
 * @returns The row of facts and controls as HTML.
 *
 * @example The strip of a repository's own page
 * ```typescript
 * stripView({ names, record, provenance, latest: null, stance: 'read', here: '/acme/widgets', clone: 'https://git.example/acme/widgets.git', now })
 * ```
 */
export function stripView(view: StripView): string {
  const { record, names } = view
  const base = escapeHtml(names.base)
  const facts = [
    record.visibility === 'public'
      ? `<li class="fact">${icon('public')}Public</li>`
      : `<li class="fact warn">${icon('private')}Private</li>`,
    `<li class="fact">${originOf(view)}</li>`,
    `<li class="fact"><a href="${base}/branches" title="The trunk: every branch starts from it">${icon('trunk')}${escapeHtml(record.defaultBranch)}</a></li>`,
    view.latest === null
      ? ''
      : `<li class="fact"><a href="${base}/tags" title="The newest tag">${icon('tag')}${escapeHtml(view.latest.name)}</a></li>`,
  ]
  const stances = STANCES.map((stance) => {
    const [label, says] = STANCE_SAYS[stance]
    return `<a rel="nofollow" href="${escapeHtml(preferAddress('stance', stance, view.here))}" title="${says}"${stance === view.stance ? ' aria-current="true"' : ''}>${icon(stance)}${label}</a>`
  })
  const address = escapeHtml(view.clone)
  return [
    `<div class="strip"><ul class="facts">${facts.join('')}</ul>`,
    `<div class="acts">${view.stance === null ? '' : `<nav class="stances" aria-label="Stance">${stances.join('')}</nav>`}`,
    `<details class="pop"><summary class="btn">${icon('download')}Clone</summary><div class="pop-body"><p>Clone over HTTPS</p><div class="clone"><code data-copy>${address}</code></div>${record.visibility === 'public' ? '' : '<p>A private repository asks for a token: make one on <a href="/-/profile">your profile</a> and give it as the password.</p>'}<p><a href="${addressOf(names.base, 'tree', record.defaultBranch, [])}">Browse the trunk</a></p></div></details></div></div>`,
  ].join('')
}

/**
 * Writes the links between the pages of a repository's history, which have no stance: changes, commits, branches and tags.
 *
 * @param names - The repository as its pages name it.
 * @param revision - The revision the first two lead to.
 * @param current - The page shown.
 * @returns The links, the current one marked.
 *
 * @example The commits page of a branch
 * ```typescript
 * historyNav(names, 'main', 'Commits')
 * ```
 */
export function historyNav(names: RepositoryNames, revision: string, current: 'Changes' | 'Commits' | 'Branches' | 'Tags' | null): string {
  const base = escapeHtml(names.base)
  const links: readonly (readonly [string, string])[] = [
    ['Changes', addressOf(names.base, 'changes', revision, [])],
    ['Commits', addressOf(names.base, 'commits', revision, [])],
    ['Branches', `${base}/branches`],
    ['Tags', `${base}/tags`],
  ]
  return `<div class="strip"><nav class="stances" aria-label="History">${links.map(([label, href]) => `<a href="${href}"${label === current ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav></div>`
}
