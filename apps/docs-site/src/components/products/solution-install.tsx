import type { Product } from '@/lib/products'
import { DownloadsCount } from '@/components/downloads-count'
import { getPackageFacts } from '@/lib/package-facts'
import { filePage } from '@/lib/repository'
import { InstallCommand } from './install-command'

/** How a meta link is recognised at rest: a soft underline that firms on hover and focus, no pill and no arrow. */
export const META_LINK =
  'rounded-sm text-slate-600 underline decoration-slate-300 decoration-1 underline-offset-4 transition-colors hover:text-slate-900 hover:decoration-current focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden dark:text-slate-300 dark:decoration-slate-600 dark:hover:text-white'

/** Props for {@link SolutionInstall}. */
export interface SolutionInstallProps {
  /** The solution the page introduces */
  product: Product
  /** Whether the package is installed as a development dependency, as a toolchain is */
  dev?: boolean
  /** Extra classes for the block, for its spacing in the page */
  className?: string
}

/**
 * The install line every solution page opens with, and under it the two
 * facts a reader checks before running it: the licence, linked to the
 * repository's licence text, and how many times the package has been
 * downloaded, linked to the downloads page focused on it.
 *
 * The licence is the package's own declaration, not a constant, so the row
 * cannot claim a licence the manifest does not. The count is left out when no
 * downloads have been collected, rather than shown as a guess.
 * @param props - See {@link SolutionInstallProps}
 * @param props.product - The solution the page introduces
 * @param props.dev - Whether it installs as a development dependency
 * @param props.className - Extra classes for the block
 * @returns The install line and its facts
 */
export function SolutionInstall({ product, dev = false, className = '' }: SolutionInstallProps) {
  const license = getPackageFacts(product.packageName)?.license ?? ''
  const command = `npm install ${dev ? '--save-dev ' : ''}${product.packageName}`
  return (
    <div className={className}>
      <InstallCommand command={command} />
      <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-1 text-sm">
        {license === '' ? null : (
          <a href={filePage('LICENSE.md')} target="_blank" rel="noopener noreferrer" className={META_LINK}>
            {license}
            <span className="sr-only"> licence (opens in a new tab)</span>
          </a>
        )}
        {license === '' ? null : (
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
        )}
        <DownloadsCount packageName={product.packageName} className={META_LINK} />
      </p>
    </div>
  )
}
