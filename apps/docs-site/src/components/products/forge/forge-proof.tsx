import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { CodeBlock } from '@/components/code-block'
import { H2 } from '@/components/heading-with-anchor'
import { FORGE_REPO_URL, REPO_URL } from '@/lib/site'
import { ExternalMark } from '../solution-links'
import { REASONS } from './forge-content'

/** Props for {@link ForgeProof}. */
export interface ForgeProofProps {
  /** The Forge product */
  product: Product
}

/**
 * Why a developer would care, and the proof that it is real: the reasons to
 * run Forge beside the instance this project runs, with a check a reader can
 * make in one command. The command asks each host for the tip of the branch
 * and nothing else, so it costs the instance next to nothing, unlike a clone.
 *
 * @param props - See {@link ForgeProofProps}
 * @param props.product - The Forge product
 * @returns The section
 */
export function ForgeProof({ product }: ForgeProofProps) {
  const check = [FORGE_REPO_URL, REPO_URL].map((url) => `git ls-remote \\\n  ${url} HEAD`).join('\n')
  return (
    <section aria-labelledby="forge-why" className="forge-band border-y border-slate-200 dark:border-slate-800">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-16 lg:px-8 lg:py-20">
        <div className="lg:col-span-5">
          <H2 id="forge-why" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Why run your own
          </H2>
          <ol className="mt-8 grid gap-7">
            {REASONS.map((reason, index) => (
              <li key={reason.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                <span className="forge-ink font-mono text-sm font-semibold leading-7" aria-hidden="true">
                  0{index + 1}
                </span>
                <div>
                  <h3 className="text-lg font-semibold leading-7 text-slate-900 dark:text-white">{reason.title}</h3>
                  <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">{reason.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:p-8 dark:border-slate-800 dark:bg-slate-900">
            <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
              Running now
            </p>
            <h3 className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              This project keeps its code on it
            </h3>
            <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-300">
              This site&apos;s own source is served by a Forge instance. It follows the GitHub repository, backs itself up, and anyone can
              read it without an account. Ask both hosts for their latest commit:
            </p>
            <CodeBlock code={check} language="bash" layout="full" className="mt-5" />
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Both print the same commit, give or take the moment the mirror takes to follow.
            </p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {product.evidence.map((proof) => (
                <li key={proof.href}>
                  <TrackedLink
                    href={proof.href}
                    event={{ kind: 'product', product: product.id, destination: proof.kind }}
                    external={proof.href.startsWith('http')}
                    className="group flex h-full flex-col rounded-xl border border-slate-200 p-4 transition-colors hover:border-[var(--cube-forge-ink)] dark:border-slate-700"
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
    </section>
  )
}
