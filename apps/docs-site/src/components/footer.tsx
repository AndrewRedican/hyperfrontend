import { TrackedLink } from '@/components/analytics/tracked-link'
import { ConsentSettingsButton } from '@/components/consent/consent-settings-button'
import { DevHuntBadge } from '@/components/devhunt-badge'
import { SiteFeedback } from '@/components/feedback/site-feedback'
import { ADDRESSES, filePage } from '@/lib/repository'
import { FORGE_REPO_URL } from '@/lib/site'
import Link from 'next/link'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { docLayout } from '../lib/doc-layout'
import { SUPPORT_ROUTE } from '../lib/support'

// why: on a phone a link is a touch target, so each row is held to 40px there; beside a mouse the row sits at its text's height
const FOOTER_LINK_CLASSES =
  'inline-flex items-center text-sm text-slate-500 hover:text-slate-900 max-md:min-h-10 dark:text-slate-400 dark:hover:text-white'

/** One group of footer links: a few related destinations that wrap together as a unit. */
const FOOTER_GROUP_CLASSES = 'flex flex-wrap items-center justify-center gap-x-5 md:justify-end'

/** Props for {@link Footer}. */
export interface FooterProps {
  /**
   * Width classes for the bar's inner row, for a page whose own shell is wider
   * than the default. Defaults to {@link docLayout.bar}.
   */
  width?: string
}

/**
 * The site's footer: its links, the website's own rating, the DevHunt badge
 * and the licence line.
 *
 * Wide, it is two columns read row by row: the licence line faces the links,
 * and the badge faces the rating, so the rating costs no height of its own.
 * Narrow, it is one centred column that leads with the links, whose three
 * groups (the project, what to read, the legal pages) each wrap as a unit.
 * @param props - See {@link FooterProps}.
 * @param props.width - Width classes for the bar's inner row
 * @returns The footer.
 */
export function Footer({ width = docLayout.bar }: FooterProps = {}) {
  return (
    <footer className="border-t border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div
        className={`grid grid-cols-1 justify-items-center gap-y-6 py-10 md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:justify-items-stretch md:gap-x-12 md:gap-y-5 ${width} ${docLayout.gutter}`}
      >
        <nav
          aria-label="Footer"
          className="flex flex-col items-center md:col-start-2 md:row-start-1 md:flex-row md:flex-wrap md:justify-end md:gap-x-8"
        >
          <div className={FOOTER_GROUP_CLASSES}>
            <TrackedLink
              href={ADDRESSES.repository.base}
              event={{ kind: 'repo', location: 'footer' }}
              external
              className={FOOTER_LINK_CLASSES}
            >
              GitHub
            </TrackedLink>
            <a href={FORGE_REPO_URL} target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASSES}>
              Forge mirror
            </a>
            <a href="https://github.com/sponsors/AndrewRedican" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASSES}>
              Sponsor
            </a>
            <Link href={SUPPORT_ROUTE} className={FOOTER_LINK_CLASSES}>
              Support
            </Link>
          </div>
          <div className={FOOTER_GROUP_CLASSES}>
            <a href="/feed.xml" className={FOOTER_LINK_CLASSES}>
              Articles feed
            </a>
            {/* note: Agents probe /llms.txt directly rather than reading footers; the link is here so a person can find the Markdown corpus too. */}
            <a href="/llms.txt" className={FOOTER_LINK_CLASSES}>
              Docs for LLMs
            </a>
          </div>
          <div className={FOOTER_GROUP_CLASSES}>
            <Link href="/privacy" className={FOOTER_LINK_CLASSES}>
              Privacy
            </Link>
            <Link href="/terms" className={FOOTER_LINK_CLASSES}>
              Terms
            </Link>
            {/* note: The persistent way back into the consent dialog; renders nothing while measurement is dormant. */}
            <ConsentSettingsButton className={FOOTER_LINK_CLASSES} />
          </div>
        </nav>

        {/* why: the website's rating, a different question from a page's usefulness; renders nothing in a build with feedback switched off */}
        <SiteFeedback className="justify-center text-sm md:col-start-2 md:row-start-2 md:justify-end" />

        <div className="md:col-start-1 md:row-start-2">
          <DevHuntBadge />
        </div>

        <p className="text-center text-sm text-slate-500 md:col-start-1 md:row-start-1 md:text-left dark:text-slate-400">
          &copy; {createDate().getFullYear()} HyperFrontend.{' '}
          <a
            href={filePage('LICENSE.md')}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-slate-900 hover:underline dark:hover:text-white"
          >
            MIT License
          </a>
          .
        </p>
      </div>
    </footer>
  )
}
