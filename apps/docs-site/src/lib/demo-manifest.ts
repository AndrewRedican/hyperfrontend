import type { ProductId } from './products'
import { DEMO_ORIGINS } from './demo-origins'
import { directoryPage, filePage } from './repository'

/** Where the feature's origin sits relative to the docs-site host. */
export type DemoBoundary = 'same-origin' | 'cross-origin-same-site' | 'cross-site'

/** A capability a demo shows working, the catalogue's filter vocabulary. */
export type DemoCapability = 'contracts' | 'liveness' | 'display-modes' | 'composition' | 'nesting' | 'shared-state' | 'payloads'

/** A link into the repository showing how a demo's integration is built. */
export interface DemoSourceLink {
  /** Short label naming what the link shows. */
  label: string
  /** Absolute address of the file or directory on the repository's host. */
  href: string
}

/** One demo in the catalogue. */
export interface DemoManifestEntry {
  /** Stable slug: the demo's route segment, its catalogue card id, and its analytics key. */
  slug: string
  /** Display title. */
  title: string
  /** What the demo shows technically, in a few words: the catalogue card's one line. */
  summary: string
  /** How to play with the demo and what to watch for, shown beside the live stage. */
  description: string
  /** Origin boundary the live embed crosses, labeled in the UI. */
  boundary: DemoBoundary
  /** URL the live feature app is served from; absent while the demo is in planning. */
  featureUrl?: string
  /** `true` once the demo's implementation is merged but its live origin has not deployed yet. */
  built?: boolean
  /** `true` when the stage offers stretching the demo over the page. */
  expandable?: boolean
  /** `true` when expanding opens the demo afresh for the overlay, and collapsing opens it afresh for the card; otherwise one session is carried across both scenes. */
  reopensOnExpand?: boolean
  /** Frameworks on each side of the boundary. */
  stack: string
  /** Every framework or runtime the demo's apps are written in, searchable by name; empty while in planning. */
  frameworks: readonly string[]
  /** The capabilities the demo shows working, most prominent first. */
  shows: readonly DemoCapability[]
  /** `true` for the one live demo the catalogue leads with. */
  featured?: boolean
  /** High-value source locations for the demo's host and hostee implementations. */
  sourceLinks?: readonly DemoSourceLink[]
}

/** Every demo, in catalogue order: live demos first. */
export const DEMO_MANIFEST: readonly DemoManifestEntry[] = [
  {
    slug: 'clock',
    title: 'Clock',
    summary: 'A Vue feature on another site, driven by a React host through its typed contract.',
    description:
      'A luxury timepiece coin: navy sunburst dial on one face, a steel case-back LCD on the other. Spin it: the resting face is the clock’s format, and every flip is contract traffic.',
    boundary: 'cross-site',
    // why: Next inlines a public variable only where the code names it literally, so each demo reads its own override by name.
    featureUrl: process.env['NEXT_PUBLIC_CLOCK_FEATURE_URL'] ?? DEMO_ORIGINS.clock.deployed,
    stack: 'Vue 3 feature · React host',
    frameworks: ['Vue', 'React'],
    shows: ['contracts', 'liveness', 'display-modes'],
    sourceLinks: [
      { label: 'Feature app (Vue)', href: directoryPage('apps/demos/clock') },
      { label: 'Contract', href: filePage('apps/demos/clock/clock.contract.ts') },
      { label: 'Host embed (React)', href: filePage('apps/docs-site/src/components/demos/demo-embed.tsx') },
      { label: 'Host console', href: filePage('apps/docs-site/src/components/demos/demo-host-console.tsx') },
    ],
  },
  {
    slug: 'heartbeat',
    title: 'Heartbeat',
    summary: 'Liveness and latency, and what a host does when a feature stops answering.',
    description:
      'An anatomical heart whose every contraction is contract traffic. Tap for extra beats, hold to flatline, and watch the host draw the ECG, pop toasts, and materialise a skull.',
    boundary: 'cross-site',
    featureUrl: process.env['NEXT_PUBLIC_HEARTBEAT_FEATURE_URL'] ?? DEMO_ORIGINS.heartbeat.deployed,
    stack: 'React 19 feature · vanilla-TS host',
    frameworks: ['React', 'TypeScript'],
    shows: ['liveness', 'contracts'],
    sourceLinks: [
      { label: 'Feature app (React)', href: directoryPage('apps/demos/heartbeat') },
      { label: 'Contract', href: filePage('apps/demos/heartbeat/heartbeat.contract.ts') },
      { label: 'Rhythm engine', href: filePage('apps/demos/heartbeat/src/rhythm/rhythm-engine.ts') },
      { label: 'Host page (vanilla TS)', href: filePage('apps/demos/heartbeat/src/host/main.ts') },
    ],
  },
  {
    slug: 'koi-pond',
    title: 'Koi Pond',
    summary: 'Eight separately deployed framework apps composed into one continuous scene.',
    description:
      'Eight frameworks, eight separate applications, one continuous scene. Expand the pond and stock it: add koi, remove them, keep two of a framework side by side. Disturb the water and watch the shoal scatter across the boundary; hover a fish to see which framework renders it.',
    boundary: 'cross-site',
    featureUrl: process.env['NEXT_PUBLIC_KOI_POND_FEATURE_URL'] ?? DEMO_ORIGINS['koi-pond'].deployed,
    expandable: true,
    reopensOnExpand: true,
    stack: 'Eight feature apps · vanilla-TS pond host',
    frameworks: ['React', 'Vue', 'Svelte', 'Solid', 'Preact', 'Lit', 'Angular', 'TypeScript'],
    shows: ['composition', 'nesting', 'contracts'],
    featured: true,
    sourceLinks: [
      { label: 'Pond host (vanilla TS)', href: directoryPage('apps/demos/koi-pond/host') },
      { label: 'Koi contract', href: filePage('apps/demos/koi-pond/lib/src/contract/koi-fish.contract.ts') },
      { label: 'Shared koi model', href: directoryPage('apps/demos/koi-pond/lib') },
      { label: 'The eight fish apps', href: directoryPage('apps/demos/koi-pond') },
    ],
  },
  {
    slug: 'chess',
    title: 'Chess',
    summary: 'Competing features negotiating shared state through the host.',
    description: 'Two boards, one game: competing features negotiating shared state through the host.',
    boundary: 'cross-site',
    stack: 'In planning',
    frameworks: [],
    shows: ['shared-state'],
  },
  {
    slug: 'events',
    title: 'Events',
    summary: 'A feature that is itself a host, chained across origins.',
    description: 'Russian-doll nesting: a feature that is itself a host, chained across origins.',
    boundary: 'cross-origin-same-site',
    stack: 'In planning',
    frameworks: [],
    shows: ['nesting'],
  },
  {
    slug: 'file-share',
    title: 'File Share',
    summary: 'Real payloads across the boundary: chunking, progress and back-pressure.',
    description: 'Moving real payloads across the boundary: chunking, progress, and back-pressure.',
    boundary: 'cross-site',
    stack: 'In planning',
    frameworks: [],
    shows: ['payloads'],
  },
  {
    slug: 'views',
    title: 'Views',
    summary: 'One feature in four display modes: embedded, dialog, popup and standalone.',
    description: 'One feature, four display modes: embedded, dialog, popup, and standalone.',
    boundary: 'cross-origin-same-site',
    stack: 'In planning',
    frameworks: [],
    shows: ['display-modes'],
  },
]

/** Human-readable boundary labels for the gallery UI. */
export const BOUNDARY_LABELS: Record<DemoBoundary, string> = {
  'same-origin': 'same origin',
  'cross-origin-same-site': 'cross-origin, same site',
  'cross-site': 'cross-site',
}

/** Reader-facing names of the capabilities, in the order the catalogue offers them as filters. */
export const CAPABILITY_LABELS: Record<DemoCapability, string> = {
  composition: 'Multi-framework composition',
  contracts: 'Typed contracts',
  liveness: 'Liveness and recovery',
  'display-modes': 'Display modes',
  nesting: 'Nested hosts',
  'shared-state': 'Shared state',
  payloads: 'Large payloads',
}

/** Root of every demo's own page. */
export const DEMOS_ROUTE = '/demos/'

/** The solution every demo is built with, which each demo page credits and is shared with the card of. */
export const DEMOS_PRODUCT: ProductId = 'features'

/**
 * Whether a demo has a running app to open, and so a page of its own.
 *
 * @param entry - The demo to judge.
 * @returns `true` when the demo has a live origin.
 */
export function isLiveDemo(entry: DemoManifestEntry): boolean {
  return entry.featureUrl !== undefined
}

/**
 * Where a demo is presented: its own page when it is live, its card in the
 * catalogue while it is in planning.
 *
 * @param entry - The demo to link.
 * @returns The site-relative address, with a trailing slash before any fragment.
 * @example
 * ```typescript
 * demoHref(koiPond) // '/demos/koi-pond/'
 * demoHref(chess) // '/demos/#chess'
 * ```
 */
export function demoHref(entry: DemoManifestEntry): string {
  return isLiveDemo(entry) ? `${DEMOS_ROUTE}${entry.slug}/` : `${DEMOS_ROUTE}#${entry.slug}`
}

/**
 * The live demos, each of which has a page of its own.
 *
 * @param entries - The manifest to read; the site's own when left out.
 * @returns The live entries, in catalogue order.
 */
export function liveDemos(entries: readonly DemoManifestEntry[] = DEMO_MANIFEST): DemoManifestEntry[] {
  return entries.filter(isLiveDemo)
}
