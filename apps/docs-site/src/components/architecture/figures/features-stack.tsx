import type { MapPackage } from '@/lib/architecture-page'
import { packageAccentHue } from '@/components/package/package-accents'
import { markdownToInlineHtml } from '@/lib/markdown'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { PackageChip } from '../package-chip'
import { Caps, Connector, FigureFrame, Station } from './figure-kit'

/** The package whose layer runs only when a session chooses a security protocol. */
const CHOSEN = '@hyperfrontend/network-protocol'

/** Props for {@link FeaturesStack}. */
export interface FeaturesStackProps {
  /** The runtime stack table's rows, top layer first: the package as a link, then what it owns, as Markdown */
  rows: readonly string[][]
}

/** One layer of the stack: its package and what it owns. */
interface Layer extends MapPackage {
  /** What the package owns, as inline HTML */
  owns: string
}

/** Props for {@link Slab}. */
interface SlabProps {
  /** The package's hue */
  hue: number
  /** Whether the layer runs only sometimes */
  optional: boolean
}

/**
 * One layer of the stack as a slab seen from above, in its package's hue.
 *
 * @param props - See {@link SlabProps}
 * @param props.hue - The package's hue
 * @param props.optional - Whether the layer runs only sometimes, drawn as an outline
 * @returns The slab
 */
function Slab({ hue, optional }: SlabProps) {
  const fill = (lightness: number) => (optional ? 'none' : `hsl(${hue} 62% ${lightness}%)`)
  return (
    <svg
      viewBox="0 0 40 28"
      className={`pa-slab h-7 w-10 shrink-0 ${optional ? 'pa-slab-optional' : ''}`}
      style={{ color: `hsl(${hue} 55% 50%)` }}
      aria-hidden="true"
    >
      <path d="M2 11 20 2l18 9-18 9z" fill={fill(64)} />
      <path d="M2 11l18 9v6L2 17z" fill={fill(42)} />
      <path d="M38 11 20 20v6l18-9z" fill={fill(52)} />
    </svg>
  )
}

/**
 * The package a row's first cell links to.
 *
 * @param cell - The cell, a code-formatted package name as a link
 * @returns Its name and page
 * @throws {Error} When the cell is not a package link, so a reworded table fails the build rather than lose a layer
 */
function packageOf(cell: string): MapPackage {
  const match = /^\[`([^`]+)`\]\(([^)]+)\)$/.exec(cell)
  if (!match) throw createError(`the runtime stack table names no package in "${cell}"`)
  return { name: match[1], href: match[2] }
}

/**
 * The runtime stack drawn as the layers it is: the two handles a page holds
 * on top, then each package as a slab in its own hue with what it owns, the
 * envelope's layer in outline because it runs only when a session chooses a
 * protocol, and the browser's `postMessage` at the bottom carrying it all.
 *
 * The layers come from the document's table, so the page draws the table
 * rather than repeating it beneath the drawing.
 *
 * @param props - See {@link FeaturesStackProps}
 * @param props.rows - The table's rows
 * @returns The figure
 */
export async function FeaturesStack({ rows }: FeaturesStackProps) {
  const layers: Layer[] = await promiseAll(
    rows.map(async ([link, owns]) => ({ ...packageOf(link ?? ''), owns: await markdownToInlineHtml(owns ?? '') }))
  )
  return (
    <FigureFrame
      interactive
      label="The runtime stack, top to bottom: the host page and the feature app hold their handles; then features, nexus, network-protocol when a protocol is chosen, and cryptography; then postMessage."
    >
      <div className="grid grid-cols-2 gap-3">
        <Station title="host page" note="holds the shell handle" className="text-center" />
        <Station title="feature app" note="holds the feature handle" className="text-center" />
      </div>
      <Connector down />
      <ol className="pa-stack flex flex-col gap-2">
        {layers.map((layer) => {
          const optional = layer.name === CHOSEN
          return (
            <li
              key={layer.name}
              className={`pa-layer grid grid-cols-[2.5rem_1fr] items-center gap-3 rounded-xl border px-3 py-2.5 @xl:grid-cols-[2.5rem_17.5rem_1fr] ${optional ? 'border-dashed' : ''}`}
            >
              <Slab hue={packageAccentHue(layer.name)} optional={optional} />
              <div className="flex flex-wrap items-center gap-2">
                <PackageChip entry={layer} />
                {optional ? <span className="text-[0.7rem] text-slate-500 dark:text-slate-400">when a protocol is chosen</span> : null}
              </div>
              <div
                className="col-span-2 text-sm leading-snug text-slate-600 @xl:col-span-1 dark:text-slate-300 [&_code]:font-mono [&_code]:text-[0.85em]"
                dangerouslySetInnerHTML={{ __html: layer.owns }}
              />
            </li>
          )
        })}
      </ol>
      <Connector down />
      <div className="pa-band rounded-xl border px-4 py-2 text-center">
        <code className="font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">postMessage</code>
        <Caps className="mt-0.5">the browser&apos;s channel between windows</Caps>
      </div>
    </FigureFrame>
  )
}
