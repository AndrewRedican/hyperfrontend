import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { H2 } from '@/components/heading-with-anchor'
import { directoryPage, filePage } from '@/lib/repository'
import { ExternalMark } from '../solution-links'
import { LatestRun } from './latest-run'

/** Props for {@link ProofSection}. */
export interface ProofSectionProps {
  /** The Workspace product */
  product: Product
  /** How many packages this repository publishes, counted from the site's list of published libraries at build time */
  published: number
}

/** One file of this repository a reader can open to see hf configured. */
interface ConfigPiece {
  /** The path, as the reader sees it */
  label: string
  /** Its page on the repository host */
  href: string
  /** What it shows, in a few words */
  says: string
}

/**
 * The evidence: this repository is checked and released by hf, and the
 * reader can open each piece to see how. The count of published packages
 * comes from the site's list of them and the run from the run-state service,
 * so neither is a figure someone must remember to update.
 *
 * @param props - See {@link ProofSectionProps}
 * @param props.product - The Workspace product
 * @param props.published - How many packages this repository publishes
 * @returns The section
 */
export function ProofSection({ product, published }: ProofSectionProps) {
  const pieces: ConfigPiece[] = [
    { label: 'hf.json', href: filePage('hf.json'), says: 'Every target, declared once for every project.' },
    { label: 'hooks.config.ts', href: filePage('hooks.config.ts'), says: 'The commit and push checks, as named steps.' },
    {
      label: 'tools/package',
      href: directoryPage('tools/package/src/executors'),
      says: 'A local executor that wraps the packaged version executor, found by name before it.',
    },
  ]

  return (
    <section aria-labelledby="workspace-proof" className="wp-band border-y border-slate-200 dark:border-slate-800">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <H2 id="workspace-proof" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          This repository ships through it
        </H2>
        <div className="mt-8 grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="min-w-0 lg:col-span-5">
            <p className="leading-relaxed text-slate-600 dark:text-slate-300">
              All {published} published @hyperfrontend packages, this one included, are type checked, tested, built, versioned and released
              by hf. Open the configuration that does it:
            </p>
            <ol className="mt-8 grid gap-6">
              {pieces.map((piece, index) => (
                <li key={piece.label} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                  <span className="wp-ink font-mono text-sm leading-7 font-semibold" aria-hidden="true">
                    0{index + 1}
                  </span>
                  <div>
                    <a
                      href={piece.href}
                      className="font-mono text-base leading-7 font-semibold text-slate-900 underline-offset-4 hover:underline dark:text-white"
                    >
                      {piece.label}
                    </a>
                    <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">{piece.says}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="min-w-0 lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:p-8 dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
                Running now
              </p>
              <h3 className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">The newest run on main</h3>
              <p className="mt-3 mb-6 leading-relaxed text-slate-600 dark:text-slate-300">
                Every push to main goes through hf in CI, on Linux, Windows and macOS. This is the latest run to finish, read live.
              </p>
              <LatestRun />
              <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                {product.evidence.map((proof) => (
                  <li key={proof.href}>
                    <TrackedLink
                      href={proof.href}
                      event={{ kind: 'product', product: product.id, destination: proof.kind }}
                      external={proof.href.startsWith('http')}
                      className="group flex h-full flex-col rounded-xl border border-slate-200 p-4 transition-colors hover:border-[var(--wp-ink)] dark:border-slate-700"
                    >
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {proof.label}
                        {proof.href.startsWith('http') ? (
                          <>
                            <ExternalMark className="ml-1.5 inline-block h-[0.7em] w-[0.7em] align-[0.05em] text-slate-400" />
                            <span className="sr-only"> (opens in a new tab)</span>
                          </>
                        ) : null}
                      </span>
                      <span className="mt-1 text-sm text-slate-600 dark:text-slate-400">{proof.proves}</span>
                    </TrackedLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
