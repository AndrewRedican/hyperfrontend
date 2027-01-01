import type { GuideIndexEntry } from '@/lib/guides'

/** The leading words a how-to title starts with, dropped so the title reads as the job itself. */
const HOW_TO_PREFIX = 'How to '

/** What each kind of guide is called where an offer names it. */
const KIND_LABELS: Readonly<Record<GuideIndexEntry['type'], string>> = {
  tutorial: 'Tutorial',
  'how-to': 'How-to guide',
  troubleshooting: 'Troubleshooting guide',
  recipe: 'Recipe',
}

/** A guide as a pitch row offers it: what it does, how long it takes, and what kind of guide it is. */
export interface GuideOffer {
  /** The guide's title, as the job it does */
  title: string
  /** Site-relative route of the guide */
  href: string
  /** Estimated minutes to the working result */
  minutes: number
  /** What kind of guide it is, as a reader would call it */
  kind: string
}

/**
 * A guide's title as the job it does: "How to mirror a repository" becomes
 * "Mirror a repository", and a title that is already a job is left alone.
 * @param title - The guide's title
 * @returns The title without its how-to lead
 * @example
 * ```typescript
 * jobTitle('How to fix "Converting circular structure to JSON"') // 'Fix "Converting circular structure to JSON"'
 * ```
 */
export function jobTitle(title: string): string {
  if (!title.startsWith(HOW_TO_PREFIX)) return title
  const rest = title.slice(HOW_TO_PREFIX.length)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/**
 * The offer a pitch row makes for a guide, or null when the guide corpus has
 * not been generated and the row has to stand without it.
 * @param slug - Which guide the row offers
 * @param guides - The compiled guide corpus
 * @returns The offer, or null
 */
export function guideOffer(slug: string, guides: readonly GuideIndexEntry[]): GuideOffer | null {
  const guide = guides.find((entry) => entry.slug === slug)
  if (!guide) return null
  return { title: jobTitle(guide.title), href: guide.route, minutes: guide.estMinutes ?? 0, kind: KIND_LABELS[guide.type] }
}
