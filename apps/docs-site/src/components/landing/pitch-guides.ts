import type { GuideIndexEntry } from '@/lib/guides'
import { formatArticleDate } from '@/lib/article-format'
import { DEMO_MANIFEST } from '@/lib/demo-manifest'

/** The leading words a how-to title starts with, dropped so the title reads as the job itself. */
const HOW_TO_PREFIX = 'How to '

/** A guide as a pitch row offers it: what it does, how long it takes, and why it can be trusted. */
export interface GuideOffer {
  /** The guide's title, as the job it does */
  title: string
  /** Site-relative route of the guide */
  href: string
  /** Estimated minutes to the working result */
  minutes: number
  /** Why a reader can expect it to work: when its code last ran, or the demo it runs in */
  proof: string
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
 * Why a guide can be trusted to work, in a few words: the demo its code runs
 * in, or the day its examples were last run.
 * @param guide - The index entry whose verification record is read
 * @returns The proof line
 */
function proofOf(guide: GuideIndexEntry): string {
  if (guide.verification.kind === 'demo') {
    const demo = DEMO_MANIFEST.find((entry) => entry.slug === guide.demo)
    return demo ? `Runs in the ${demo.title} demo` : 'Runs in shipped demo code'
  }
  return `Tested ${formatArticleDate(guide.verification.verifiedOn ?? '')}`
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
  return { title: jobTitle(guide.title), href: guide.route, minutes: guide.estMinutes ?? 0, proof: proofOf(guide) }
}
