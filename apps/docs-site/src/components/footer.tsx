import { TrackedLink } from '@/components/analytics/tracked-link'
import { ConsentSettingsButton } from '@/components/consent/consent-settings-button'
import { DevHuntBadge } from '@/components/devhunt-badge'
import { ADDRESSES, filePage } from '@/lib/repository'
import { FORGE_REPO_URL } from '@/lib/site'
import Link from 'next/link'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { docLayout } from '../lib/doc-layout'
import { SUPPORT_ROUTE } from '../lib/support'

const FOOTER_LINK_CLASSES = 'text-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'

/** Props for {@link Footer}. */
export interface FooterProps {
  /**
   * Width classes for the bar's inner row, for a page whose own shell is wider
   * than the default. Defaults to {@link docLayout.bar}.
   */
  width?: string
}

export function Footer({ width = docLayout.bar }: FooterProps = {}) {
  return (
    <footer className="border-t border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div className={`py-12 ${width} ${docLayout.gutter}`}>
        <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
          <div className="flex flex-col items-center gap-4 sm:items-start">
            <p className="text-sm text-slate-500 dark:text-slate-400">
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
            <DevHuntBadge />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-6">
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
            <a href="/feed.xml" className={FOOTER_LINK_CLASSES}>
              Articles feed
            </a>
            {/* note: Agents probe /llms.txt directly rather than reading footers; the link is here so a person can find the Markdown corpus too. */}
            <a href="/llms.txt" className={FOOTER_LINK_CLASSES}>
              Docs for LLMs
            </a>
            <Link href={SUPPORT_ROUTE} className={FOOTER_LINK_CLASSES}>
              Support
            </Link>
            <Link href="/privacy" className={FOOTER_LINK_CLASSES}>
              Privacy
            </Link>
            <Link href="/terms" className={FOOTER_LINK_CLASSES}>
              Terms
            </Link>
            {/* note: The persistent way back into the consent dialog; renders nothing while measurement is dormant. */}
            <ConsentSettingsButton className={FOOTER_LINK_CLASSES} />
          </div>
        </div>
      </div>
    </footer>
  )
}
