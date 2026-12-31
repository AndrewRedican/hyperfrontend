import type { ReactNode } from 'react'
import { Caps, Connector, FigureFrame } from './figure-kit'

/** Props for {@link Hop}. */
interface HopProps {
  /** Who acts */
  who: string
  /** What it does, as code or words */
  act: ReactNode
  /** Whether the message is sealed while it is here */
  sealed?: boolean
}

/**
 * One place the message passes, with the state it is in there.
 *
 * @param props - See {@link HopProps}
 * @param props.who - Who acts
 * @param props.act - What it does
 * @param props.sealed - Whether the message is sealed here
 * @returns The place
 */
function Hop({ who, act, sealed = false }: HopProps) {
  return (
    <div className={`pa-station flex min-w-0 flex-1 flex-col gap-1 rounded-xl border px-3.5 py-2.5 ${sealed ? 'pa-sealed' : ''}`}>
      <Caps>{who}</Caps>
      <div className="text-[0.8125rem] leading-snug text-slate-700 dark:text-slate-200">{act}</div>
    </div>
  )
}

/** Props for {@link Code}. */
interface CodeProps {
  /** The code's text */
  children: ReactNode
}

/**
 * Code inside a figure's sentence.
 *
 * @param props - The code
 * @param props.children - The code's text
 * @returns The code
 */
function Code({ children }: CodeProps) {
  return <code className="font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">{children}</code>
}

/**
 * One product message crossing a sealed channel. The handlers at either end
 * see plaintext; between the two envelopes the message is sealed, numbered by
 * a counter, and a counter seen before is rejected before the message opens.
 *
 * @returns The figure
 */
export function FeaturesSealed() {
  return (
    <FigureFrame label="A sealed message. The host sends DATA; the host's envelope takes the next counter and seals it with AES-GCM; postMessage carries the sealed frame; the feature's envelope rejects a replayed counter and opens it; the feature receives DATA.">
      <div className="flex flex-col items-stretch @2xl:flex-row @2xl:items-stretch">
        <Hop who="host" act={<Code>send(&apos;DATA&apos;, payload)</Code>} />
        <Connector />
        <Hop sealed who="envelope · host" act="next counter, seal with AES-GCM" />
        <Connector
          label={
            <span className="inline-flex items-center gap-1">
              <svg viewBox="0 0 12 12" className="pa-lock h-3 w-3" aria-hidden="true">
                <path d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5M2.5 5.5h7v5h-7z" />
              </svg>
              postMessage
            </span>
          }
        />
        <Hop sealed who="envelope · feature" act="reject a replayed counter, open" />
        <Connector />
        <Hop who="feature" act={<Code>on(&apos;DATA&apos;, payload)</Code>} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="pa-key-plain h-2.5 w-2.5 rounded-sm border" /> plaintext
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="pa-key-sealed h-2.5 w-2.5 rounded-sm border" /> sealed
        </span>
      </div>
    </FigureFrame>
  )
}
