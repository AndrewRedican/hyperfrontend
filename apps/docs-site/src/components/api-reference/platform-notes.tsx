'use client'

import type { ReactNode } from 'react'
import type { IsomorphicMirror, PlatformDeclaration, TypeDocNode } from './types'
import { FlipSwitch } from '@/components/flip-switch'
import { IsomorphicIcon, ISOMORPHIC_MEANING } from '@/components/isomorphic-mark'
import { useAnchoredPlacement } from '@/hooks/use-anchored-placement'
import { usePinnedPast } from '@/hooks/use-pinned-past'
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { runtimeLabel, runtimeName } from './api-isomorphic'
import { CopyButton } from './copy-button'
import { useRuntimeChoice } from './runtime-context'

/** Props for the notes a declaration of an isomorphic package carries. */
interface PlatformNoteProps {
  /** The declaration, under the name its entry exports it */
  node: TypeDocNode
}

/**
 * The runtimes a declaration names, in a phrase: `browser and Node.js`.
 *
 * @param platforms - Its platforms
 * @returns The phrase
 */
function runtimesPhrase(platforms: readonly IsomorphicMirror[]): string {
  const labels = platforms.map((platform) => runtimeName(platform.runtime))
  return labels.length <= 2 ? labels.join(' and ') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/**
 * The badge an export of an isomorphic package's shared entry carries when its platforms
 * declare it separately: `isomorphic` when every platform does, `<runtime> only` when only
 * some do. Activating it, by pointer, touch or keyboard, opens the import path and the source
 * of each platform's declaration; Escape, a second activation or a press elsewhere closes it.
 * A platform-neutral export carries no badge: it is one declaration wherever it is imported.
 * @param props - See {@link PlatformNoteProps}.
 * @param props.node - The declaration
 * @returns The badge, or nothing for a platform-neutral export
 */
export function PlatformBadge({ node }: PlatformNoteProps) {
  const platforms = node.platforms ?? []
  if (platforms.length === 0) return null
  return <PlatformPopover name={node.name} platforms={platforms} exclusive={node.exclusive === true} />
}

/** Props for {@link PlatformPopover}. */
interface PlatformPopoverProps {
  /** The exported name */
  name: string
  /** Each platform declaring it */
  platforms: readonly PlatformDeclaration[]
  /** Whether only these platforms export it */
  exclusive: boolean
}

/**
 * The badge's button and the panel it opens.
 * @param props - See {@link PlatformPopoverProps}.
 * @param props.name - The exported name
 * @param props.platforms - Each platform declaring it
 * @param props.exclusive - Whether only these platforms export it
 * @returns The badge
 */
function PlatformPopover({ name, platforms, exclusive }: PlatformPopoverProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const placement = useAnchoredPlacement(open, containerRef, panelRef, { align: 'start' })
  const runtimes = runtimesPhrase(platforms)
  const label = exclusive ? `${platforms.map((platform) => runtimeLabel(platform.runtime)).join(', ')} only` : 'isomorphic'

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && event.target instanceof Node && !containerRef.current.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    panelRef.current?.querySelector<HTMLElement>('button, a')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span ref={containerRef} className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={exclusive ? `${label}: show its import path` : `Isomorphic on ${runtimes}: show each platform's import path`}
        title={exclusive ? undefined : ISOMORPHIC_MEANING}
        className={`api-kind api-platform-badge inline-flex items-center gap-1 rounded-sm px-2 py-0.5 font-medium ${
          exclusive ? 'api-platform-badge--exclusive' : 'api-platform-badge--isomorphic'
        }`}
      >
        <IsomorphicIcon className="h-3.5 w-3.5" />
        {label}
        {!exclusive && (
          <span className="api-platform-badge__runtimes" aria-hidden="true">
            {platforms.map((platform) => (
              <span key={platform.runtime} className="api-platform-badge__runtime">
                {runtimeLabel(platform.runtime)}
              </span>
            ))}
          </span>
        )}
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={`Where ${name} is imported from`}
          style={placement.style}
          className="absolute z-80 w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <p className="mb-2 text-xs text-slate-600 dark:text-slate-400">
            {exclusive
              ? `Only the ${runtimes} entry point exports ${name}.`
              : `One contract, implemented separately for each platform. Import ${name} from the entry point for the runtime you target.`}
          </p>
          <ul className="space-y-2">
            {platforms.map((platform) => (
              <li key={platform.runtime} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                <div className="flex items-center gap-3">
                  <span className="mr-auto text-xs font-semibold text-slate-700 dark:text-slate-200">{runtimeLabel(platform.runtime)}</span>
                  {platform.sources?.[0]?.url && (
                    <a
                      href={platform.sources[0].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-primary-600 dark:text-slate-400 dark:decoration-slate-600 dark:hover:text-primary-400"
                    >
                      Source
                    </a>
                  )}
                  <CopyButton text={`import { ${name} } from '${platform.importPath}'`} size="sm" />
                </div>
                <code className="mt-1 block whitespace-normal font-mono text-xs text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                  {platform.importPath}
                </code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </span>
  )
}

/**
 * The link to a declaration's source: one per platform for an export each platform declares
 * separately, else the declaration's own.
 * @param props - See {@link PlatformNoteProps}.
 * @param props.node - The declaration
 * @returns The links, or nothing when no source is known
 */
export function SourceLinks({ node }: PlatformNoteProps) {
  const linked = (node.platforms ?? []).filter((platform) => platform.sources?.[0]?.url)
  const linkClass =
    'text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-primary-600 dark:decoration-slate-600 dark:hover:text-primary-400'
  if (linked.length > 0) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>View source:</span>
        {linked.map((platform) => (
          <a key={platform.runtime} href={platform.sources?.[0]?.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {runtimeLabel(platform.runtime)}
          </a>
        ))}
      </div>
    )
  }
  const url = node.sources?.[0]?.url
  if (!url) return null
  return (
    <div className="mt-3">
      <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
        View source
      </a>
    </div>
  )
}

/**
 * An import path with a line-break opportunity after every slash, so a path too long for its
 * line breaks between its segments rather than inside one.
 *
 * @param path - The import path
 * @returns The path's segments, each slash followed by a break opportunity
 */
function breakableAtSlashes(path: string): ReactNode[] {
  return path.split('/').map((segment, index) =>
    index === 0 ? (
      segment
    ) : (
      <Fragment key={index}>
        /<wbr />
        {segment}
      </Fragment>
    )
  )
}

/** Props for {@link PlatformImport}. */
interface PlatformImportProps {
  /** Each platform's entry point of the mirrored entry */
  mirrors: readonly IsomorphicMirror[]
  /** The runtime shown first: the page's own, on a platform's page */
  initialRuntime?: string
  /** Whether any export is declared per platform; when none is, every platform's entry point exports the same declarations */
  isomorphic: boolean
  /** Whether the runtime switch stays in view under the site bar once the header scrolls away: for a page's one main header */
  pin?: boolean
}

/**
 * The import header of a mirrored entry's page: the shared API is imported from each
 * platform's own entry point, so the reader picks the runtime and copies its path. On a page of
 * an isomorphic package the runtime is the page's, which every code block on it follows too.
 *
 * It is one row where it fits: the label, the path with its copy button, and the switch at the
 * end. A narrower header drops the label, which the package's own page carries, then wraps the
 * path at its slashes, and only a phone-narrow one puts the switch below the path.
 * @param props - See {@link PlatformImportProps}.
 * @param props.mirrors - Each platform's entry point
 * @param props.initialRuntime - The runtime shown first
 * @param props.isomorphic - Whether any export is declared per platform
 * @param props.pin - Whether the switch stays in view once the header scrolls away
 * @returns The header
 */
export function PlatformImport({ mirrors, initialRuntime, isomorphic, pin = false }: PlatformImportProps) {
  const choice = useRuntimeChoice()
  const [own, setOwn] = useState(initialRuntime ?? mirrors[0]?.runtime ?? '')
  // why: on a page of an isomorphic package the runtime is the page's, so every switch and every code block on it follows one choice
  const runtime = choice?.runtime ?? own
  const setRuntime = choice?.setRuntime ?? setOwn
  const switchRef = useRef<HTMLButtonElement>(null)
  const pinnedRight = usePinnedPast(switchRef, pin && mirrors.length > 1)
  const chosen = mirrors.find((mirror) => mirror.runtime === runtime) ?? mirrors[0]
  if (chosen === undefined) return null
  const options = mirrors.map((mirror) => ({ value: mirror.runtime, label: runtimeLabel(mirror.runtime) }))
  return (
    <div className="api-platform-import @container mb-6 rounded-lg bg-slate-50 px-4 py-2.5 dark:bg-slate-800/50">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {isomorphic ? (
          <span
            title={ISOMORPHIC_MEANING}
            className="api-platform-badge api-platform-badge--isomorphic hidden shrink-0 cursor-help items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium @3xl:inline-flex"
          >
            <IsomorphicIcon className="h-3.5 w-3.5" />
            isomorphic
          </span>
        ) : (
          <span
            title="Each runtime's entry point exports the same declarations"
            className="hidden shrink-0 cursor-help text-xs text-slate-600 @3xl:inline dark:text-slate-400"
          >
            Platform-neutral
          </span>
        )}
        {/* why: the path takes what room the row leaves and wraps inside it, so the switch keeps its place until the header is too narrow for both */}
        <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-2">
          {/* why: the mono face sets its letters higher in the line than the sans labels beside it, so with baselines level its glyphs read a pixel high; the nudge centres them by eye */}
          <code className="min-w-0 translate-y-px whitespace-normal font-mono text-sm font-semibold text-slate-900 [overflow-wrap:anywhere] dark:text-white">
            {breakableAtSlashes(chosen.importPath)}
          </code>
          <CopyButton text={`import {} from '${chosen.importPath}'`} size="sm" />
        </div>
        <FlipSwitch
          buttonRef={switchRef}
          label="Runtime"
          value={chosen.runtime}
          onChange={setRuntime}
          options={options}
          // why: once pinned, the copy under the site bar is the switch, so the one in the header leaves no second outline crossing beneath the bar
          className={`ml-auto shrink-0 ${pinnedRight === null ? '' : 'invisible'}`}
        />
      </div>
      {pinnedRight !== null && (
        <div className="api-runtime-pin" style={{ right: pinnedRight }}>
          <FlipSwitch label="Runtime" value={chosen.runtime} onChange={setRuntime} options={options} />
        </div>
      )}
    </div>
  )
}
