import type { PageGit, TreeEntry } from './git'
import type { ReadmePlace, ReadmeRenderer } from './readme'
import type { ReadmeView } from './views/readme'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { escapeHtml } from './html'
import { joinReadme } from './readme'
import { readmeText } from './views/readme'

/** A README whose page has to wait for the renderer, which it does after it gave its slot back. */
export interface PendingReadme {
  /** The file's name. */
  readonly name: string
  /** The file's blob id, which keys the render. */
  readonly blob: string
  /** The file's Markdown. */
  readonly source: string
  /** Where the README is viewed. */
  readonly place: ReadmePlace
}

/** What a directory's page knows of its README once its Git calls are made: nothing to show, what to show, or a render to wait for. */
export type ReadmePlan = ReadmeView | PendingReadme | null

/** What a README is planned with. */
export interface ReadmePlanDeps {
  /** The repository's Git calls. */
  readonly git: PageGit
  /** The README renderer. */
  readonly readme: ReadmeRenderer
}

/** The largest README shown, in bytes; a larger one is named with a link to its page. */
export const README_TEXT_BYTES = 524288

/** The largest Markdown README rendered, in bytes; a larger one is shown as text. */
export const README_MARKDOWN_BYTES = 65536

// note: The names a README goes by, in the order they are looked for, compared without regard to case.
const NAMES: readonly string[] = /*#__PURE__*/ freeze(['readme.md', 'readme.markdown', 'readme', 'readme.txt'])

const GAVE_UP = 'This README could not be rendered, so it is shown as text.'
const BUSY = 'The README renderer is busy, so this README is shown as text; reload the page to render it.'

/**
 * Finds a directory's README: the first of the names a README goes by that a file of the directory has.
 *
 * @param entries - The directory's entries.
 * @returns The file's entry, or `null` for a directory without one.
 */
function pick(entries: readonly TreeEntry[]): TreeEntry | null {
  for (const name of NAMES) {
    const entry = entries.find(
      (candidate) => candidate.type === 'blob' && candidate.mode !== '120000' && candidate.name.toLowerCase() === name
    )
    if (entry !== undefined) return entry
  }
  return null
}

/**
 * Plans the README of a directory while the page holds its slot: which file it is, and what is read of it. A README past 524,288 bytes is
 * named and not read. A plain one, any README of an instance without a render worker, and Markdown past 65,536 bytes are read and shown
 * as text. Markdown the renderer keeps by its blob id is shown from what is kept without reading the file, and any other Markdown is read
 * and left for the renderer.
 *
 * @param deps - The repository's Git calls and the renderer.
 * @param entries - The directory's entries.
 * @param place - The repository, the revision and the directory the README is viewed at.
 * @returns What to show, a render to wait for, or `null` for a directory without a README.
 *
 * @example In a directory's page, under its slot
 * ```typescript
 * const plan = await planReadme({ git: visit.git, readme: deps.readme }, listing.entries, place)
 * ```
 */
export async function planReadme(deps: ReadmePlanDeps, entries: readonly TreeEntry[], place: ReadmePlace): Promise<ReadmePlan> {
  const entry = pick(entries)
  if (entry === null) return null
  const { name } = entry
  const size = entry.size as number
  if (size > README_TEXT_BYTES) {
    const address = escapeHtml(
      [place.base, 'blob', place.revision, ...[...place.directory, name].map((part) => encodeURIComponent(part))].join('/')
    )
    return freeze({
      name,
      line: `<a href="${address}"><code>${escapeHtml(name)}</code></a> is too large to show here (${size} bytes)`,
      body: '',
    })
  }
  const rendering = deps.readme.enabled && /\.(?:md|markdown)$/i.test(name)
  const kept = rendering && size <= README_MARKDOWN_BYTES ? deps.readme.cached(entry.id) : null
  if (kept?.kind === 'rendered') return shown(name, kept.html, joinReadme(kept.parts, place))
  const source = (await deps.git.blob(entry.id, README_TEXT_BYTES)).bytes.toString('utf8')
  if (kept !== null) return freeze({ name, line: GAVE_UP, body: readmeText(source) })
  if (rendering && size <= README_MARKDOWN_BYTES) return freeze({ name, blob: entry.id, source, place })
  return freeze({ name, line: rendering ? 'This README is over 64 KiB, so it is shown as text.' : null, body: readmeText(source) })
}

/**
 * Writes a rendered README's view.
 *
 * @param name - The file's name.
 * @param html - Whether the README held HTML, which is not shown.
 * @param body - The README's HTML.
 * @returns The view, with the line that says HTML was dropped when it was.
 */
function shown(name: string, html: boolean, body: string): ReadmeView {
  return freeze({ name, line: html ? 'This file holds HTML, which is not shown.' : null, body })
}

/**
 * Settles a README's plan once the page gave its slot back: a README left for the renderer waits for its render, at most the renderer's
 * wait and deadline, and is shown rendered, or as text under the line that says the renderer gave up or was busy.
 *
 * @param readme - The README renderer.
 * @param plan - What the page planned under its slot.
 * @returns What to show, or `null` for a directory without a README.
 *
 * @example After the slot was given back
 * ```typescript
 * const view = await settleReadme(deps.readme, plan)
 * ```
 */
export async function settleReadme(readme: ReadmeRenderer, plan: ReadmePlan): Promise<ReadmeView | null> {
  if (plan === null) return null
  if (!('blob' in plan)) return plan
  const outcome = await readme.render(plan.blob, plan.source)
  if (outcome.kind === 'rendered') return shown(plan.name, outcome.html, joinReadme(outcome.parts, plan.place))
  return freeze({ name: plan.name, line: outcome.kind === 'busy' ? BUSY : GAVE_UP, body: readmeText(plan.source) })
}
