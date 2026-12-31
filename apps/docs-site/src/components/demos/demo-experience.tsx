'use client'

import type { DemoManifestEntry } from '@/lib/demo-manifest'
import type { EmbedStatus } from './demo-embed'
import type { DemoShell } from './demo-wiring'
import { useState } from 'react'
import { DemoEmbed } from './demo-embed'
import { getDemoTheme } from './demo-fallback-card'
import { DemoHostConsole } from './demo-host-console'
import { ExpandButton, ExpandedChrome } from './expanded-chrome'
import { useExpandedEmbed } from './use-expanded-embed'

/** Props for {@link DemoExperience}. */
export interface DemoExperienceProps {
  /** The live demo the page presents. */
  entry: DemoManifestEntry
  /** What the page says about the demo, set beside the stage and above the console. */
  children: React.ReactNode
}

/**
 * A live demo's own page body: the demo running on its stage, what the page
 * says about it, and the host console driving its session.
 *
 * The stage mounts one session for as long as the page is open; leaving the
 * page unmounts the embed, which destroys the session through its polite
 * teardown. An expandable demo offers to stretch itself over the viewport;
 * while it does, the page behind it is dimmed, so a translucent scene reads as
 * the one thing on screen rather than as water over the page's words, and the
 * console switches to its compact widget floated above the scene.
 * @param props - See {@link DemoExperienceProps}.
 * @param props.entry - The live demo the page presents
 * @param props.children - What the page says about the demo
 * @returns The stage, the words and the console.
 */
export function DemoExperience({ entry, children }: DemoExperienceProps) {
  const [shell, setShell] = useState<DemoShell | null>(null)
  const [status, setStatus] = useState<EmbedStatus>('connecting')
  const { expanded, sessionKey, expand, collapse, holdShell } = useExpandedEmbed({
    expandable: entry.expandable ?? false,
    reopens: entry.reopensOnExpand ?? false,
    stageKey: 0,
    onShell: setShell,
  })
  const theme = getDemoTheme(entry.slug)

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
      <div className="relative mx-auto w-full max-w-120">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
          <div className={`absolute h-96 w-[24rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl ${theme.glowOuter}`} />
          <div className={`absolute h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl ${theme.glowCore}`} />
        </div>
        {expanded ? <div aria-hidden className="fixed inset-0 z-199 bg-slate-950/80" /> : null}
        {/* why: Expanded, the stage restyles into a fixed overlay; nothing above it may be a transform, filter or z-indexed stacking context, or the overlay would be trapped under the site header. */}
        <div className={expanded ? 'fixed inset-0 z-200' : 'relative aspect-square w-full'}>
          <DemoEmbed
            key={sessionKey}
            entry={entry}
            className="h-full w-full"
            frameless={expanded}
            onStatus={setStatus}
            onShell={holdShell}
          />
          {entry.expandable && status === 'live' && !expanded ? <ExpandButton title={entry.title} onExpand={expand} /> : null}
          {expanded ? <ExpandedChrome title={entry.title} onCollapse={collapse} /> : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        {children}
        {status === 'offline' ? (
          <p className="mt-4 text-sm text-amber-700 dark:text-amber-300">
            The demo has not answered yet; its server may still be waking up. Reload the page to try again.
          </p>
        ) : null}
        <DemoHostConsole entry={entry} shell={shell} overlaid={expanded} />
      </div>
    </div>
  )
}
