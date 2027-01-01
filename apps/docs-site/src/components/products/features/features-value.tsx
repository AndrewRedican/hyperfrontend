import type { ReactNode } from 'react'
import { canonicalHref } from '@/lib/canonical-href'
import { FilmTile } from './film-tile'

/** One reason a team would compose applications rather than code. */
interface Benefit {
  /** The benefit, as a short claim */
  title: string
  /** What it means in practice, in a sentence */
  body: string
  /** Its glyph */
  glyph: ReactNode
}

/**
 * What composing applications buys, as the package's own "Why use" states it.
 * Each is a property of the browser's frame boundary plus the contract, not a
 * promise about any team's code.
 */
const BENEFITS: readonly Benefit[] = [
  {
    title: 'Teams agree on messages, nothing else',
    body: 'Framework, bundler, dependency versions and release schedule stay each team’s own. The contract is the only thing they share.',
    glyph: <MessagesGlyph />,
  },
  {
    title: 'A failure stays on its side of the frame',
    body: 'An exception, a global or a stray stylesheet stays in the feature’s own document, and the host can see a feature fall silent and reopen it.',
    glyph: <FrameGlyph />,
  },
  {
    title: 'The host decides what a feature may do',
    body: 'The frame boundary, the sandbox and permissions the host grants, and the envelope you choose set the limits.',
    glyph: <ShieldGlyph />,
  },
]

/** Props for {@link FeaturesValue}. */
export interface FeaturesValueProps {
  /** The section heading's id */
  headingId: string
}

/**
 * Why a developer should care, before how it works: three benefits, the price
 * paid for them and where the alternative fits better, and the launch film
 * for the reader who would rather watch the idea than read it.
 * @param props - See {@link FeaturesValueProps}.
 * @param props.headingId - The section heading's id
 * @returns The section body.
 */
export function FeaturesValue({ headingId }: FeaturesValueProps) {
  return (
    <>
      <ul className="mt-10 grid gap-4 md:grid-cols-3" aria-labelledby={headingId}>
        {BENEFITS.map((benefit) => (
          <li key={benefit.title} className="fx-card rounded-2xl border p-5 sm:p-6">
            <span className="fx-soft fx-ink grid h-10 w-10 place-items-center rounded-xl">{benefit.glyph}</span>
            <p className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">{benefit.title}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{benefit.body}</p>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-4 md:grid-cols-5">
        <div className="fx-cost rounded-2xl border p-5 sm:p-6 md:col-span-3">
          <p className="font-mono text-[11px] font-medium tracking-[0.16em] text-amber-700 uppercase dark:text-amber-400">The price</p>
          <p className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">The boundary is the cost</p>
          <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Every feature is a separate document with its own load, and an embedded feature cannot draw outside its frame. When every team
            shares a framework, a design system and a trust boundary, loading code into one runtime, as Module Federation does, is usually
            the better fit.
          </p>
          <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            <a href={canonicalHref('/articles/hyperfrontend-vs-module-federation')} className="fx-ink hover:underline">
              HyperFrontend vs. Module Federation <span aria-hidden="true">→</span>
            </a>
            <a href={canonicalHref('/docs/is-hyperfrontend-right-for-you')} className="fx-ink hover:underline">
              Will it fit your project? <span aria-hidden="true">→</span>
            </a>
          </p>
        </div>
        <div className="md:col-span-2">
          <FilmTile />
        </div>
      </div>
    </>
  )
}

function MessagesGlyph() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.5" y="5" width="7" height="14" rx="2" />
      <rect x="14.5" y="5" width="7" height="14" rx="2" />
      <path d="M9.5 10h5m-1.5-1.5L14.5 10 13 11.5M14.5 14h-5m1.5-1.5L9.5 14l1.5 1.5" />
    </svg>
  )
}

function FrameGlyph() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <rect x="9" y="9" width="9" height="8" rx="1.5" strokeDasharray="2 2" />
      <path d="M12 12l3 2m0-2l-3 2" />
    </svg>
  )
}

function ShieldGlyph() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  )
}
