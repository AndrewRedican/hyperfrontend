'use client'

import type { ReactNode } from 'react'
import type { ArchitecturePart } from './architecture-figure'
import { canonicalHref } from '@/lib/canonical-href'
import { useState } from 'react'
import { ArchitectureFigure } from './architecture-figure'

/** One of the three parts the figure draws, as the legend names and explains it. */
interface ArchitectureSurface {
  /** Which part of the drawing it is */
  id: ArchitecturePart
  /** Its name */
  title: string
  /** What it does, in a sentence */
  description: string
  /** The architecture section that explains it */
  href: string
  /** Its glyph */
  icon: ReactNode
}

/**
 * The legend, in the order a message travels: from the host, through the broker, to the shell.
 *
 * Each links to the section that replaced the one the old architecture page
 * carried for it, as `lib/architecture-anchors.ts` maps them: `runtime-flow`,
 * `broker-channel-model` and `the-shell-pattern`.
 */
const SURFACES: readonly ArchitectureSurface[] = [
  {
    id: 'host',
    title: 'Host application',
    description: 'Your page opens the feature in the display mode it chooses, sizes the frame, and decides when the session ends.',
    href: '/docs/libraries/features/architecture#opening-a-session',
    icon: <HostIcon />,
  },
  {
    id: 'broker',
    title: 'Message broker',
    description:
      'One nexus channel carries only the messages the contract declares, checked on both sides, sealed when you choose an envelope.',
    href: '/docs/libraries/nexus/architecture',
    icon: <BrokerIcon />,
  },
  {
    id: 'shell',
    title: 'Feature shell',
    description:
      'The package hf build makes of a feature: the runtime, the contract and the feature’s URL, seated in a frame on its own origin.',
    href: '/docs/libraries/features/architecture#shell-generation',
    icon: <ShellIcon />,
  },
]

/** Props for {@link HowItWorks}. */
export interface HowItWorksProps {
  /** The section heading's id, for the page's own links to it */
  headingId: string
  /** Where the whole architecture is described */
  architectureHref: string
}

/**
 * How Features composes two applications, as one drawing and the three parts
 * it is made of. The drawing shows the arrangement; the legend beside it says
 * what each part is for and links to the section that explains it; pointing
 * at either lifts the same part in both.
 * @param props - See {@link HowItWorksProps}.
 * @param props.headingId - The section heading's id
 * @param props.architectureHref - Where the whole architecture is described
 * @returns The rendered section.
 */
export function HowItWorks({ headingId, architectureHref }: HowItWorksProps) {
  const [highlight, setHighlight] = useState<ArchitecturePart | null>(null)

  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
      <div className="lg:col-span-7">
        <ArchitectureFigure highlight={highlight} onHighlight={setHighlight} />
      </div>
      <div className="lg:col-span-5">
        <ol className="flex flex-col gap-3" aria-labelledby={headingId}>
          {SURFACES.map((surface, index) => (
            <li key={surface.id}>
              <a
                href={canonicalHref(surface.href)}
                onMouseEnter={() => setHighlight(surface.id)}
                onMouseLeave={() => setHighlight(null)}
                onFocus={() => setHighlight(surface.id)}
                onBlur={() => setHighlight(null)}
                className={`fx-card group flex gap-4 rounded-2xl border p-4 transition-colors focus-visible:outline-hidden sm:p-5 ${highlight === surface.id ? 'is-lit' : ''}`}
              >
                <span className="fx-soft fx-ink grid h-10 w-10 shrink-0 place-items-center rounded-xl">{surface.icon}</span>
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2">
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-slate-500">{`0${index + 1}`}</span>
                    <span className="font-display font-semibold text-slate-900 dark:text-white">
                      {surface.title}
                      <span
                        aria-hidden="true"
                        className="ml-1.5 inline-block text-slate-400 transition-transform group-hover:translate-x-0.5"
                      >
                        →
                      </span>
                    </span>
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-slate-600 dark:text-slate-400">{surface.description}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
        <a
          href={canonicalHref(architectureHref)}
          className="fx-ink mt-5 inline-flex items-center gap-1.5 px-1 text-sm font-medium hover:underline"
        >
          Follow a session from mount to close <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  )
}

function HostIcon() {
  return (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25"
      />
    </svg>
  )
}

function ShellIcon() {
  return (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6.75 7.5l3 2.25-3 2.25m4.5 0h3m-9 8.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z"
      />
    </svg>
  )
}

function BrokerIcon() {
  return (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
    </svg>
  )
}
