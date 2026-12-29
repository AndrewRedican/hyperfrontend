import type { Attribution, AttributionWire } from '@/lib/first-party/attribution'
import { dayLabel, formatCount, formatShare, spanLabel } from '@/lib/download-analytics/format'
import { REMAINDER_CAUTION } from '@/lib/first-party/markdown'
import { FIRST_PARTY_SOURCES } from '@/lib/first-party/model'
import { recordsFrom, SOURCE_LABELS } from '@/lib/first-party/sources'

/** Props for {@link AttributionPanel}. */
export interface AttributionPanelProps {
  /** What the days in view hold, set against what is on record as ours */
  figures: Attribution
  /** The ledger packed for the page */
  wire: AttributionWire
  /** What the figures are of: every package, one, or several */
  scope: string
}

/** One part of npm's count, as the bar draws it or its key names it. */
interface Part {
  /** Which part it is, which is also what styles it */
  kind: 'observed' | 'inferred' | 'possible' | 'remainder'
  /** What a reader is told it is */
  label: string
  /** Its downloads */
  value: number
}

/**
 * What is on record as this project's own fetches among the downloads in view.
 *
 * npm's count is the whole bar and stays the figure the page states. The
 * parts on record as ours are marked inside it and everything else is named
 * a remainder and nothing more, with the part of it the same records would
 * allow to be ours hatched. Days no record covers are counted apart and nothing
 * is said about them: a day without a record is not a day without a fetch.
 * @param props - See {@link AttributionPanelProps}.
 * @param props.figures - What the days in view hold
 * @param props.wire - The ledger packed for the page
 * @param props.scope - What the figures are of
 * @returns The panel.
 * @example
 * ```tsx
 * <AttributionPanel figures={attributeBetween(sum, own, covered, from, to, through)} wire={attribution} scope="All packages" />
 * ```
 */
export function AttributionPanel({ figures, wire, scope }: AttributionPanelProps) {
  const sources = FIRST_PARTY_SOURCES.flatMap((source) => {
    const from = recordsFrom(wire.coverage[source])
    return from === null ? [] : [{ from, words: `${SOURCE_LABELS[source].toLowerCase()} from ${dayLabel(from)}` }]
  })
    .sort((a, b) => a.from - b.from)
    .map((entry) => entry.words)
  const records = (
    <p className="dl-note dl-own__sources">
      On record: {sources.join(', ')}. Each is counted only from the day its records begin. How each fetch is known, and what the estimate
      leaves out, is in the <a href="/docs/downloads.md">Markdown version of this page</a>.
    </p>
  )

  if (figures.from === null || figures.to === null) {
    return (
      <div className="dl-own">
        <p className="dl-own__lead">No record of our own fetches exists for the days in view, so none of these downloads is attributed.</p>
        {records}
      </div>
    )
  }

  const ours = figures.observed + figures.inferred
  const possible = figures.ceiling - ours
  // why: the remainder is everything not on record as ours, so what may be ours as well is a part of it and the bar draws it as one
  const drawn: Part[] = [
    { kind: 'observed', label: 'Ours, observed', value: figures.observed },
    { kind: 'inferred', label: 'Ours, inferred', value: figures.inferred },
    { kind: 'possible', label: 'Of the remainder, possibly ours', value: possible },
    { kind: 'remainder', label: 'The rest of the remainder', value: figures.remainder - possible },
  ]
  const parts: Part[] = [
    drawn[0],
    drawn[1],
    { kind: 'remainder', label: 'Remainder', value: figures.remainder },
    { kind: 'possible', label: 'of it possibly ours', value: possible },
  ]
  const share = figures.counted === 0 ? null : formatShare(ours / figures.counted)

  return (
    <div className="dl-own">
      <p className="dl-own__lead">
        <strong>{formatCount(ours)}</strong> of the {formatCount(figures.counted)} downloads npm counted for {scope.replace(/^All/, 'all')},{' '}
        {spanLabel(figures.from, figures.to)}, are on record as fetched by our own pipeline, hosting and tooling
        {share === null ? '' : ` (${share})`}. The same records allow {formatCount(figures.ceiling)} at most.
      </p>
      <div className="dl-own__bar" role="img" aria-label={drawn.map((part) => `${part.label}: ${formatCount(part.value)}`).join('. ')}>
        {drawn.map((part) =>
          part.value > 0 ? (
            <span
              key={part.kind}
              data-kind={part.kind}
              style={{ flexGrow: part.value }}
              title={`${part.label}: ${formatCount(part.value)}`}
            />
          ) : null
        )}
      </div>
      <ul className="dl-own__key">
        {parts.map((part) => (
          <li key={part.kind}>
            <span className="dl-own__swatch" data-kind={part.kind} aria-hidden="true" />
            <strong>{formatCount(part.value)}</strong>
            <span>{part.label}</span>
          </li>
        ))}
      </ul>
      <p className="dl-note dl-own__caution">
        {REMAINDER_CAUTION}
        {figures.unknown === 0
          ? ''
          : ` A further ${formatCount(figures.unknown)} downloads in view were counted on days outside ${spanLabel(figures.from, figures.to)}, which no record of ours covers: nothing is said about them.`}
      </p>
      {records}
    </div>
  )
}
