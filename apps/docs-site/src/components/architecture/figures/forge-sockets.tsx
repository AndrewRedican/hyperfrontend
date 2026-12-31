import type { ReactNode } from 'react'
import { Caps, Connector, Drop, FigureFrame, Station } from './figure-kit'

/** Where the package's entries are documented. */
const DOCS = '/docs/libraries/forge'

/** The entries that hold the contracts, as label and page. */
const CONTRACTS: ReadonlyArray<readonly [string, string]> = [
  ['root entry', `${DOCS}/`],
  ['/address', `${DOCS}/address/`],
  ['/hosts', `${DOCS}/hosts/`],
  ['/runs', `${DOCS}/runs/`],
]

/** The entries that implement them over one host's API each. */
const ADAPTERS: ReadonlyArray<readonly [string, string]> = [
  ['/github', `${DOCS}/github/`],
  ['/gitlab', `${DOCS}/gitlab/`],
  ['/forgejo', `${DOCS}/forgejo/`],
  ['/forge', `${DOCS}/forge/`],
  ['/runs/client', `${DOCS}/runs/client/`],
]

/** Props for {@link Branch}. */
interface BranchProps {
  /** Which column the branch drops into */
  side: 'left' | 'right'
  /** What travels along it */
  label: ReactNode
}

/**
 * One arm of the fork under the composition root: its share of the bar the
 * root's stem meets, then a drop with an arrow into its column. The two arms'
 * bars meet in the middle of the gap between the columns, so the fork reads as
 * one line leaving the root.
 *
 * @param props - See {@link BranchProps}
 * @param props.side - Which column it drops into
 * @param props.label - What travels along it
 * @returns The arm
 */
function Branch({ side, label }: BranchProps) {
  const bar = side === 'left' ? 'left-1/2 right-[calc(var(--gap)/-2)]' : 'left-[calc(var(--gap)/-2)] right-1/2'
  return (
    <div className="relative flex flex-col items-center pb-1">
      <div className={`pa-wire-line absolute top-0 h-0 border-t-[1.5px] ${bar}`} aria-hidden="true" />
      <div className="pa-wire-line h-6 w-0 border-l-[1.5px]" aria-hidden="true" />
      <svg viewBox="0 0 12 8" className="h-2 w-3 shrink-0" aria-hidden="true">
        <path className="pa-head" d="M2 2l4 5 4-5" />
      </svg>
      <span className="text-center font-mono text-[0.7rem] leading-tight text-slate-500 @xl:absolute @xl:left-[calc(50%+0.75rem)] @xl:right-0 @xl:top-1/2 @xl:-translate-y-1/2 @xl:text-left dark:text-slate-400">
        {label}
      </span>
    </div>
  )
}

/** Props for {@link Entry}. */
interface EntryProps {
  /** The entry's name */
  label: string
  /** Its page */
  href: string
  /** Whether it is drawn as a socket the others fit, or as a plug that fits one */
  shape: 'socket' | 'plug'
}

/**
 * One entry of the package as a link to its page, marked as a socket or a plug.
 *
 * @param props - See {@link EntryProps}
 * @param props.label - The entry's name
 * @param props.href - Its page
 * @param props.shape - Socket or plug
 * @returns The link
 */
function Entry({ label, href, shape }: EntryProps) {
  return (
    <a
      href={href}
      className="pa-entry inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold text-slate-800 transition-colors dark:text-slate-100"
    >
      <svg viewBox="0 0 12 12" className="pa-entry-mark h-3 w-3" aria-hidden="true">
        {shape === 'socket' ? (
          <path d="M2 3h8v7H2zM4.5 5.5v2M7.5 5.5v2" />
        ) : (
          <path d="M4 1.5v3M8 1.5v3M2.5 4.5h7v2.5a3.5 3.5 0 0 1-7 0zM6 10.5v1" />
        )}
      </svg>
      {label}
    </a>
  )
}

/**
 * Forge's design as a socket strip. The contracts sit at the base. A consumer
 * meets them from one side, typed against them; the adapters meet them from
 * the other, each implementing them over one host's API. Above both stands the
 * composition root, the one place that names a host: it imports an adapter,
 * or `/any-host` to pick one at run time, and hands each capability down.
 *
 * Every entry is a link to its page.
 *
 * @returns The figure
 */
export function ForgeSockets() {
  return (
    <FigureFrame
      interactive
      label="Forge's design. The composition root, the one place that names a host, imports an adapter and hands capabilities to the consumer. The consumer is typed against the contracts, and the adapters implement them."
    >
      <Station own title="composition root" note="the one place that names a host" className="mx-auto max-w-[17rem] text-center" />
      <div className="pa-wire-line mx-auto h-4 w-0 border-l-[1.5px]" aria-hidden="true" />
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-x-[var(--gap)] [--gap:0.75rem] @xl:[--gap:1.5rem]">
        <div className="flex flex-col items-stretch">
          <Branch side="left" label="hands each capability to" />
          <Station title="consumer" note="a tool, a pipeline, a site" className="text-center" />
          <Drop label="is typed against" />
        </div>
        <div className="flex flex-col items-stretch">
          <Branch side="right" label="imports one adapter" />
          <div className="pa-station rounded-xl border px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <a
                href={`${DOCS}/any-host/`}
                className="pa-entry pa-entry-switch inline-flex items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1 font-mono text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                /any-host
              </a>
              <span className="text-xs text-slate-500 dark:text-slate-400">or this, to pick the one a value or a CI job names</span>
            </div>
            <Caps className="mt-3 text-center">adapters · one host&apos;s API each</Caps>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {ADAPTERS.map(([label, href]) => (
                <Entry key={label} label={label} href={href} shape="plug" />
              ))}
            </div>
          </div>
          <Connector down label="implement" />
        </div>
      </div>
      <div className="pa-band rounded-xl border px-4 py-3">
        <Caps className="text-center">contracts · no Node.js built-in, no network</Caps>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {CONTRACTS.map(([label, href]) => (
            <Entry key={label} label={label} href={href} shape="socket" />
          ))}
        </div>
      </div>
    </FigureFrame>
  )
}
