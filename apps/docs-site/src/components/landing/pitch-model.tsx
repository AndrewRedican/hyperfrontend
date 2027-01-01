import type { ModelFlow } from '@/lib/product-pitch'

/** Props for {@link PitchModel}. */
interface PitchModelProps {
  /** The three parts, the product itself in the middle */
  model: readonly [string, string, string]
  /** Whether the parts form a pipeline or a conversation */
  flow: ModelFlow
}

/** Props for {@link Connector}. */
interface ConnectorProps {
  /** Whether the connector points both ways */
  twoWay: boolean
}

/** Props for {@link Head}. */
interface HeadProps {
  /** Which way the head points */
  towards: 'left' | 'right'
}

/**
 * An arrowhead at a fixed size, so a short connector keeps its shape.
 * @param props - See {@link HeadProps}
 * @param props.towards - Which way the head points
 * @returns The head
 */
function Head({ towards }: HeadProps) {
  return (
    <svg className="h-2.5 w-1.5 shrink-0" viewBox="0 0 6 10" aria-hidden="true">
      <path
        d={towards === 'right' ? 'M1 1l4 4-4 4' : 'M5 1L1 5l4 4'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * The line between two parts, with a head at the far end, or at both.
 * @param props - See {@link ConnectorProps}
 * @param props.twoWay - Whether the connector points both ways
 * @returns The connector
 */
function Connector({ twoWay }: ConnectorProps) {
  return (
    <span aria-hidden="true" className="pitch-ink flex min-w-4 flex-1 items-center">
      {twoWay ? <Head towards="left" /> : null}
      <span className="-mx-1.5 h-[1.5px] flex-1 bg-current" />
      <Head towards="right" />
    </span>
  )
}

/**
 * A product's shape in three parts joined by arrows, the product in the
 * middle drawn in its own ink: the whole idea of it, before any of its detail.
 * @param props - See {@link PitchModelProps}
 * @param props.model - The three parts
 * @param props.flow - Whether the parts form a pipeline or a conversation
 * @returns The model
 */
export function PitchModel({ model, flow }: PitchModelProps) {
  const [from, middle, to] = model
  const twoWay = flow === 'two-way'
  const outer =
    'rounded-full border border-slate-300 px-2.5 py-1.5 whitespace-nowrap text-slate-600 sm:px-3.5 dark:border-slate-600 dark:text-slate-300'
  return (
    <p
      role="img"
      aria-label={model.join(twoWay ? ' ⇄ ' : ' → ')}
      className="flex items-center gap-1.5 font-mono text-[11px] sm:gap-2 sm:text-sm"
    >
      <span className={outer}>{from}</span>
      <Connector twoWay={twoWay} />
      <span className="pitch-ink pitch-tint rounded-full border border-current px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3.5">
        {middle}
      </span>
      <Connector twoWay={twoWay} />
      <span className={outer}>{to}</span>
    </p>
  )
}
