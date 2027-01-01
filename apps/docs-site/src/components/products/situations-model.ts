import type { Situation } from '@/lib/product-pitch'

/** A situation the documentation backs, so a page may publish it. */
export interface PublishedSituation extends Situation {
  /** The documentation that backs the resolution */
  backedBy: string
}

/** The situations a page shows, split by how soon the reader sees them. */
export interface SituationSelection {
  /** Shown from the start */
  leading: PublishedSituation[]
  /** Shown once the reader asks for more */
  rest: PublishedSituation[]
}

/**
 * Whether the documentation backs a situation.
 * @param situation - One pain and its way out, as the pitch declares it
 * @returns Whether it names its backing
 */
function isPublished(situation: Situation): situation is PublishedSituation {
  return situation.backedBy !== null
}

/**
 * The situations a product page may publish, the ones it chose to lead with
 * first. A situation nothing in the documentation backs yet is a lead, never
 * a claim, so it is left out wherever it was listed.
 * @param situations - Every situation of a product's pitch
 * @param leading - Ids of the situations to show first, in the order to show them
 * @returns The leading situations in the given order, then the rest in the pitch's order
 * @example
 * ```typescript
 * selectSituations(PRODUCT_PITCHES.features.situations, ['stuck-upgrade']).leading.map((s) => s.id) // ['stuck-upgrade']
 * ```
 */
export function selectSituations(situations: readonly Situation[], leading: readonly string[]): SituationSelection {
  const published = situations.filter(isPublished)
  return {
    leading: leading.flatMap((id) => published.filter((situation) => situation.id === id)),
    rest: published.filter((situation) => !leading.includes(situation.id)),
  }
}
