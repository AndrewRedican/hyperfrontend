import type { AccentRGB } from '@/components/tesseract-background'
import type { DemoManifestEntry } from '@/lib/demo-manifest'
import { BOUNDARY_LABELS } from '@/lib/demo-manifest'
import { demoPreviewFor } from '@/lib/demo-preview'
import { DemoPreviewFrame } from './demo-preview-frame'

/** Why the card is standing in for the demo's live surface. */
export type FallbackStatus = 'planned' | 'built' | 'connecting' | 'offline' | 'idle'

/**
 * Resolves the resting fallback status for a demo without a live embed
 * mounted: `idle` when it could go live, `built` when the implementation is
 * merged but its origin has not deployed, `planned` otherwise.
 * @param entry - The demo to judge.
 * @returns The resting {@link FallbackStatus}.
 */
export function restingStatusFor(entry: DemoManifestEntry): FallbackStatus {
  if (entry.featureUrl !== undefined) {
    return 'idle'
  }
  return entry.built === true ? 'built' : 'planned'
}

/** Props for {@link DemoFallbackCard}. */
export interface DemoFallbackCardProps {
  /** The demo this card stands in for. */
  entry: DemoManifestEntry
  /** Why the live surface is not showing; defaults to `planned`. */
  status?: FallbackStatus
}

/** The per-demo accent classes, one distinct hue per demo. */
export interface DemoTheme {
  /** Card surface gradient and border. */
  surface: string
  /** Icon chip colors. */
  chip: string
  /** Status-pill colors for the demo's own accent. */
  pill: string
  /** Pulsing status-dot color. */
  dot: string
  /** Wide, soft ambient halo projected behind the focused card. */
  glowOuter: string
  /** Tighter, brighter ambient core behind the focused card. */
  glowCore: string
  /** Canvas `r, g, b` triples (per theme) the hero lattice tints toward while this demo holds the stage. */
  accent: AccentRGB
  /** Progress-ring `r, g, b` triples (per theme) — a brighter shade of the accent so the sweep pops off the frame. */
  ring: AccentRGB
}

/** One theme per demo slug; unknown slugs fall back to slate. */
const THEMES: Record<string, DemoTheme> = {
  clock: {
    surface: 'border-amber-200 from-amber-50 to-amber-100 dark:border-amber-900 dark:from-amber-950 dark:to-slate-950',
    chip: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400',
    pill: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    dot: 'bg-amber-500',
    glowOuter: 'bg-amber-400/25 dark:bg-amber-500/20',
    glowCore: 'bg-amber-300/40 dark:bg-amber-400/25',
    accent: { light: '217, 119, 6', dark: '251, 191, 36' },
    ring: { light: '245, 158, 11', dark: '252, 211, 77' },
  },
  chess: {
    surface: 'border-violet-200 from-violet-50 to-violet-100 dark:border-violet-900 dark:from-violet-950 dark:to-slate-950',
    chip: 'bg-violet-100 text-violet-600 dark:bg-violet-900/40 dark:text-violet-400',
    pill: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
    dot: 'bg-violet-500',
    glowOuter: 'bg-violet-400/25 dark:bg-violet-500/20',
    glowCore: 'bg-violet-300/40 dark:bg-violet-400/25',
    accent: { light: '124, 58, 237', dark: '167, 139, 250' },
    ring: { light: '139, 92, 246', dark: '196, 181, 253' },
  },
  events: {
    surface: 'border-sky-200 from-sky-50 to-sky-100 dark:border-sky-900 dark:from-sky-950 dark:to-slate-950',
    chip: 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-400',
    pill: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    dot: 'bg-sky-500',
    glowOuter: 'bg-sky-400/25 dark:bg-sky-500/20',
    glowCore: 'bg-sky-300/40 dark:bg-sky-400/25',
    accent: { light: '2, 132, 199', dark: '56, 189, 248' },
    ring: { light: '14, 165, 233', dark: '125, 211, 252' },
  },
  'file-share': {
    surface: 'border-emerald-200 from-emerald-50 to-emerald-100 dark:border-emerald-900 dark:from-emerald-950 dark:to-slate-950',
    chip: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400',
    pill: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    dot: 'bg-emerald-500',
    glowOuter: 'bg-emerald-400/25 dark:bg-emerald-500/20',
    glowCore: 'bg-emerald-300/40 dark:bg-emerald-400/25',
    accent: { light: '5, 150, 105', dark: '52, 211, 153' },
    ring: { light: '16, 185, 129', dark: '110, 231, 183' },
  },
  heartbeat: {
    surface: 'border-red-200 from-red-50 to-red-100 dark:border-red-900 dark:from-red-950 dark:to-slate-950',
    chip: 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400',
    pill: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    dot: 'bg-red-500',
    glowOuter: 'bg-red-400/25 dark:bg-red-500/20',
    glowCore: 'bg-red-300/40 dark:bg-red-400/25',
    accent: { light: '220, 38, 38', dark: '248, 113, 113' },
    ring: { light: '239, 68, 68', dark: '252, 165, 165' },
  },
  'koi-pond': {
    surface: 'border-teal-200 from-teal-50 to-teal-100 dark:border-teal-900 dark:from-teal-950 dark:to-slate-950',
    chip: 'bg-teal-100 text-teal-600 dark:bg-teal-900/40 dark:text-teal-400',
    pill: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300',
    dot: 'bg-teal-500',
    glowOuter: 'bg-teal-400/25 dark:bg-teal-500/20',
    glowCore: 'bg-teal-300/40 dark:bg-teal-400/25',
    // why: the pond paints its own water in deep blue-greens and its chrome in a mint highlight, so the hue the page lends it is the one it already uses.
    accent: { light: '13, 148, 136', dark: '45, 212, 191' },
    ring: { light: '20, 184, 166', dark: '94, 234, 212' },
  },
  views: {
    surface: 'border-indigo-200 from-indigo-50 to-indigo-100 dark:border-indigo-900 dark:from-indigo-950 dark:to-slate-950',
    chip: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-400',
    pill: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
    dot: 'bg-indigo-500',
    glowOuter: 'bg-indigo-400/25 dark:bg-indigo-500/20',
    glowCore: 'bg-indigo-300/40 dark:bg-indigo-400/25',
    accent: { light: '79, 70, 229', dark: '129, 140, 248' },
    ring: { light: '99, 102, 241', dark: '165, 180, 252' },
  },
}

/** Slate fallback theme for slugs without a dedicated entry. */
const DEFAULT_THEME: DemoTheme = {
  surface: 'border-slate-200 from-slate-50 to-slate-100 dark:border-slate-700 dark:from-slate-800 dark:to-slate-900',
  chip: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  pill: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  dot: 'bg-slate-400',
  glowOuter: 'bg-slate-400/20 dark:bg-slate-500/15',
  glowCore: 'bg-slate-300/30 dark:bg-slate-400/20',
  accent: { light: '71, 85, 105', dark: '148, 163, 184' },
  ring: { light: '100, 116, 139', dark: '203, 213, 225' },
}

/**
 * Resolves the accent theme for a demo slug, falling back to slate for slugs
 * without a dedicated entry.
 * @param slug - The demo slug to theme.
 * @returns The demo's accent theme.
 */
export function getDemoTheme(slug: string): DemoTheme {
  return THEMES[slug] ?? DEFAULT_THEME
}

/**
 * Whether a demo's fallback card paints no surface of its own.
 *
 * A feature that draws no background is transparent in the live embed, and
 * whatever the card sits on is what the visitor sees through it. A card that
 * painted its own gradient behind the still would have to drain that colour
 * out of the picture the moment the session proved itself, which is the one
 * flash the still exists to prevent, so the still is hung on the same backdrop
 * the live frame will hang on and the card contributes nothing but the clip.
 *
 * Whatever surrounds the card has to agree: a shadow or a border drawn around
 * a card with nothing in it is a frame around a hole.
 * @param slug - The demo slug to test.
 * @returns `true` when the demo's still carries its own alpha.
 * @example
 * ```tsx
 * <div className={isBareDemoCard(entry.slug) ? '' : 'shadow-xl'}>
 * ```
 */
export function isBareDemoCard(slug: string): boolean {
  return demoPreviewFor(slug)?.transparent === true
}

/** Status-pill copy per fallback status. */
const STATUS_LABELS: Record<FallbackStatus, string> = {
  planned: 'In planning',
  built: 'Built, deploy pending',
  connecting: 'Connecting…',
  offline: 'Warming up on its own origin',
  idle: 'Live demo',
}

/** Corner-label copy per fallback status. */
const CORNER_LABELS: Record<FallbackStatus, string> = {
  planned: 'shipping soon',
  built: 'going live soon',
  connecting: 'live demo',
  offline: 'live demo',
  idle: 'live demo',
}

/** Outline icon paths per demo, 24×24 viewBox. */
const ICON_PATHS: Record<string, string> = {
  clock: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z',
  chess:
    'M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 01-.657.643 48.39 48.39 0 01-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 01-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 00-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 01-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 00.657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 01-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 005.427-.63 48.05 48.05 0 00.582-4.717.532.532 0 00-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 00.658-.663 48.422 48.422 0 00-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 01-.61-.58v0z',
  events:
    'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5',
  'file-share':
    'M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15m0-3l-3-3m0 0l-3 3m3-3V15',
  heartbeat:
    'M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z',
  views:
    'M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z',
}

/** Generic sparkle icon for slugs without a dedicated glyph. */
const FALLBACK_ICON_PATH =
  'M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z'

/**
 * The outline glyph a demo is drawn with where it has no still to show.
 * @param slug - The demo slug.
 * @returns The icon's path data, 24×24 viewBox; a generic sparkle for slugs without a dedicated glyph.
 */
export function demoIconPath(slug: string): string {
  return ICON_PATHS[slug] ?? FALLBACK_ICON_PATH
}

/**
 * The one fallback surface every demo shares — shown while a demo is in
 * planning, while a live demo is connecting or offline, and on a live demo's
 * card that is not holding the stage.
 *
 * Always fills its parent (`h-full w-full`), so the parent owns the aspect
 * ratio, and only the status pill and corner label change between states.
 *
 * How much of a card there is depends on what it is holding. A demo still in
 * planning gets the full card: its accent surface at 80% opacity, a dot grid
 * for texture, and its icon and title in the middle. A demo with a still gets
 * the picture instead of the icon and the texture, and drops the title the
 * picture already gives it. A demo whose still carries its own alpha gets no
 * surface at all, for the reason in {@link isBareDemoCard}.
 * @param root0
 * @param root0.entry
 * @param root0.status
 */
export function DemoFallbackCard({ entry, status = 'planned' }: DemoFallbackCardProps) {
  const theme = getDemoTheme(entry.slug)
  const preview = demoPreviewFor(entry.slug)
  const previewed = preview !== undefined
  const bare = isBareDemoCard(entry.slug)
  return (
    <div
      className={`relative h-full w-full overflow-hidden rounded-2xl ${bare ? '' : `border bg-linear-to-br ${previewed ? '' : 'opacity-80'} ${theme.surface}`}`}
    >
      {/* note: the dot grid is the texture of an empty card; a card holding a photograph of its demo has no emptiness to texture. */}
      {previewed ? (
        <DemoPreviewFrame slug={entry.slug} theme={theme} connecting={status === 'connecting'} />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(0,0,0,0.03)_1px,transparent_0)] bg-size-[24px_24px] dark:bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.03)_1px,transparent_0)]" />
      )}
      <span className="absolute right-4 top-3 font-mono text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-500">
        {CORNER_LABELS[status]}
      </span>
      {previewed ? (
        // why: the picture names the demo, so repeating the name under it says nothing the card is not already saying; only the status the still cannot show is left, at the foot of the picture rather than over the middle of it.
        // why: the scrim carries the pills over an opaque still; a bare card has the page behind it and the pills already carry their own fills, so laying a white wash over it would put back the surface the card just dropped.
        <div
          className={`absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-4 text-center ${bare ? '' : 'bg-linear-to-t from-white/95 via-white/75 to-transparent pt-12 dark:from-slate-950/95 dark:via-slate-950/70'}`}
        >
          <StatusPills entry={entry} status={status} theme={theme} />
        </div>
      ) : (
        <div className="relative flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
          <span className={`inline-flex rounded-lg p-2.5 ${theme.chip}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-7 w-7" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d={demoIconPath(entry.slug)} />
            </svg>
          </span>
          <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white">{entry.title}</h3>
          <StatusPills entry={entry} status={status} theme={theme} />
        </div>
      )}
    </div>
  )
}

/** Props for {@link StatusPills}. */
interface StatusPillsProps {
  /** The demo the pills describe. */
  entry: DemoManifestEntry
  /** Why the live surface is not showing. */
  status: FallbackStatus
  /** The demo's accent theme. */
  theme: DemoTheme
}

/**
 * The status and boundary pills, identical whichever way the card is laid out.
 * @param props - See {@link StatusPillsProps}.
 * @param props.entry - The demo the pills describe
 * @param props.status - Why the live surface is not showing
 * @param props.theme - The demo's accent theme
 * @returns The pill row.
 */
function StatusPills({ entry, status, theme }: StatusPillsProps) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${theme.pill}`}>
        {status === 'planned' || status === 'built' || status === 'connecting' ? (
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full motion-safe:animate-pulse ${theme.dot}`} />
        ) : null}
        {STATUS_LABELS[status]}
      </span>
      <span className="rounded-full bg-white/60 px-2.5 py-1 font-medium text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
        {BOUNDARY_LABELS[entry.boundary]}
      </span>
    </div>
  )
}
