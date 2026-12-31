/**
 * @module search-engine
 *
 * Deterministic site search over the serialized index: whole-word matching,
 * explainable scores, and results grouped by what a reader is looking for.
 */

import type { SearchDocument, SearchDocumentKind } from './search-contract'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'
import { initialism, normalize, queryWords, stem, textWords, tokenize } from './search-text'

export { normalize, tokenize }

/** The result groups, in the order they are listed when equally strong. */
export const SEARCH_GROUP_IDS = freeze(['packages', 'guides', 'pages', 'sections', 'api'] as const)

/** A result group: what kind of destination its results are. */
export type SearchGroupId = (typeof SEARCH_GROUP_IDS)[number]

/** How each group is headed in the results. */
export const SEARCH_GROUP_LABELS: Readonly<Record<SearchGroupId, string>> = freeze({
  packages: 'Packages',
  guides: 'Guides',
  pages: 'Articles and pages',
  sections: 'Sections',
  api: 'API',
})

/**
 * How many results a group shows before the reader asks for the rest. A
 * group is capped so that a word naming fifty symbols still leaves room for
 * the package and the guide about it.
 */
export const SEARCH_GROUP_LIMITS: Readonly<Record<SearchGroupId, number>> = freeze({
  packages: 5,
  guides: 5,
  pages: 3,
  sections: 4,
  api: 6,
})

/**
 * One ranked search result.
 */
export interface SearchResult {
  /** Site-relative destination, including the anchor when the result targets a section */
  href: string
  /** Display title */
  title: string
  /** Document kind, for labeling; a section hit carries its parent document's kind */
  kind: SearchDocumentKind
  /** Context line: the parent document for section hits, the package for API symbols, or the document description */
  context?: string
  /** Owning npm package, where the document names one */
  package?: string
  /** The group the result is listed in */
  group: SearchGroupId
  /**
   * How strongly the reader's words name this result, from 4 (the title is the
   * query, or every word is a title word or keyword) down to 1 (a word is only
   * found inside a longer word or the description). Groups are ordered by it.
   */
  strength: number
  /** Deterministic relevance score within its group (higher first) */
  score: number
}

/**
 * One group of results.
 */
export interface SearchGroup {
  /** What kind of destination the group lists */
  id: SearchGroupId
  /** The group's heading */
  label: string
  /** The results shown: the strongest first, capped unless the group was expanded */
  results: SearchResult[]
  /** How many results the group holds in all */
  total: number
}

/**
 * The answer to one query.
 */
export interface SearchAnswer {
  /** Non-empty groups, the one naming the query most strongly first */
  groups: SearchGroup[]
  /** How many results there are across every group */
  total: number
  /**
   * True when no result contains every word of the query, and the answer
   * lists those that contain all but one instead.
   */
  partial: boolean
}

/** Options for {@link searchGrouped}. */
export interface SearchOptions {
  /** Groups to list in full rather than capped at {@link SEARCH_GROUP_LIMITS} */
  expanded?: readonly SearchGroupId[]
}

/**
 * How much a word found in each field counts. A word in the title outweighs
 * a keyword, which outweighs the package name, which outweighs the
 * description.
 */
const FIELD_WEIGHTS = { title: 100, terms: 60, package: 40, description: 25, section: 80 }

/**
 * How well a query word matches a word in a field: the same word, the same
 * word with a different ending, the start of a longer word, or found inside
 * one (only for query words of four letters or more, so `git` never matches
 * `digit`).
 */
const MATCH_QUALITY = { exact: 1, stem: 0.9, prefix: 0.6, infix: 0.3 }

/** Bonuses that reward a result for being named by the whole query rather than by its words one by one. */
const BONUSES = { titleExact: 100, titleStart: 40, titleCoverage: 40, termExact: 30 }

/**
 * A small preference for the broader destination when two results match
 * alike: a package page is where a reader finds the rest.
 */
const KIND_PRIOR: Record<SearchDocumentKind, number> = {
  library: 30,
  guide: 20,
  submodule: 15,
  architecture: 10,
  page: 10,
  article: 10,
  api: 0,
}

/** The group each document kind is listed in. */
const KIND_GROUP: Record<SearchDocumentKind, SearchGroupId> = {
  library: 'packages',
  submodule: 'packages',
  guide: 'guides',
  architecture: 'pages',
  page: 'pages',
  article: 'pages',
  api: 'api',
}

/** The words of one field, with their folded forms. */
interface PreparedField {
  /** Whole words */
  words: string[]
  /** Each word's folded form, at the same position */
  stems: string[]
}

/** One section, prepared for matching. */
interface PreparedSection {
  /** Heading text */
  title: string
  /** Anchor id */
  anchor: string
  /** The heading's words */
  field: PreparedField
  /** The heading as one run of letters and digits */
  compact: string
}

/** One document, prepared once and matched against every query. */
interface PreparedDocument {
  /** The document itself */
  doc: SearchDocument
  /** Title words */
  title: PreparedField
  /** Keyword words, with the initials of every keyword of three or more words */
  terms: PreparedField
  /** Package name words */
  package: PreparedField
  /** Description words */
  description: PreparedField
  /** The title as one run of letters and digits, and for an entry point its subpath alone too */
  titleCompacts: string[]
  /** The package name, scoped and unscoped, as runs of letters and digits */
  packageCompacts: string[]
  /** Every keyword, normalized */
  termPhrases: string[]
  /** Addressable sections */
  sections: PreparedSection[]
}

// why: The index is prepared once per loaded document list and reused by every keystroke
const prepared = createWeakMap<readonly SearchDocument[], PreparedDocument[]>()

/**
 * Prepare one field's words.
 *
 * @param words - Whole words, as {@link textWords} splits them
 * @returns The words with their folded forms
 */
function field(words: string[]): PreparedField {
  return { words, stems: words.map(stem) }
}

/**
 * Collapse text to its letters and digits, so `createBroker`, `create broker`
 * and `create-broker` all compare equal.
 *
 * @param text - Raw text
 * @returns Lowercase letters and digits only
 */
function compact(text: string): string {
  return normalize(text).replace(/ /g, '')
}

/**
 * Prepare one document for matching.
 *
 * @param doc - A serialized search document
 * @returns The document with every field split into words
 */
function prepareDocument(doc: SearchDocument): PreparedDocument {
  const terms = doc.terms ?? []
  const termWords = terms.flatMap((term) => {
    const initials = initialism(term)
    return initials ? [...textWords(term), initials] : textWords(term)
  })
  const packageName = doc.package ?? ''
  // why: an entry point's title is its import path, whose package half names every entry point of the package alike; its subpath is what names it
  const subpath =
    doc.kind === 'submodule' && packageName && doc.title.startsWith(`${packageName}/`) ? doc.title.slice(packageName.length + 1) : undefined
  return {
    doc,
    title: field(textWords(subpath ?? doc.title)),
    terms: field([...createSet(termWords)]),
    package: field(textWords(packageName)),
    description: field(textWords(doc.description ?? '')),
    titleCompacts: subpath ? [compact(doc.title), compact(subpath)] : [compact(doc.title)],
    packageCompacts: packageName ? [compact(packageName), compact(packageName.replace(/^@[^/]+\//, ''))] : [],
    termPhrases: terms.map(normalize),
    sections: (doc.sections ?? []).map((section) => ({
      title: section.title,
      anchor: section.anchor,
      field: field(textWords(section.title)),
      compact: compact(section.title),
    })),
  }
}

/**
 * The prepared form of a document list, built on first use.
 *
 * @param documents - The loaded search documents
 * @returns One prepared document per input document, in order
 */
function prepare(documents: readonly SearchDocument[]): PreparedDocument[] {
  const cached = prepared.get(documents)
  if (cached) return cached
  const built = documents.map(prepareDocument)
  prepared.set(documents, built)
  return built
}

/**
 * How well one query word matches a field.
 *
 * @param word - Normalized query word
 * @param wordStem - The query word's folded form
 * @param target - The field's prepared words
 * @returns A {@link MATCH_QUALITY} value, or 0 when the word is absent
 */
function quality(word: string, wordStem: string, target: PreparedField): number {
  if (target.words.includes(word)) return MATCH_QUALITY.exact
  if (target.stems.includes(wordStem)) return MATCH_QUALITY.stem
  if (word.length >= 2 && target.words.some((candidate) => candidate.startsWith(word))) return MATCH_QUALITY.prefix
  if (word.length >= 4 && target.words.some((candidate) => candidate.includes(word))) return MATCH_QUALITY.infix
  return 0
}

/**
 * Build the destination href for a document or section hit.
 *
 * @param url - Document route
 * @param anchor - Optional anchor
 * @returns Route with a trailing slash and optional fragment
 */
function toHref(url: string, anchor?: string): string {
  const withSlash = url.endsWith('/') ? url : `${url}/`
  return anchor ? `${withSlash}#${anchor}` : withSlash
}

/**
 * True when the field's words begin with the query words, in order.
 *
 * @param target - A prepared field
 * @param words - Normalized query words
 * @returns Whether the field reads as the query, then more
 */
function startsWithWords(target: PreparedField, words: string[]): boolean {
  return words.every((word, position) => {
    const candidate = target.words[position]
    return candidate !== undefined && (position === words.length - 1 ? candidate.startsWith(word) : candidate === word)
  })
}

/**
 * Score a document against the query, or reject it.
 *
 * @param entry - The prepared document
 * @param words - Normalized query words
 * @param queryCompact - The query as one run of letters and digits
 * @param required - How many query words must match for the document to count
 * @returns The document's result, or undefined when it does not match
 */
function scoreDocument(entry: PreparedDocument, words: string[], queryCompact: string, required: number): SearchResult | undefined {
  const { doc } = entry
  const isApi = doc.kind === 'api'
  let total = 0
  let matched = 0
  let strongEverywhere = true
  let strongInTitleOrTerms = true
  let atLeastPrefixInTitleOrTerms = true
  let strongInTitle = true
  let atLeastPrefixInTitle = true
  let titleHits = 0

  for (const word of words) {
    const wordStem = stem(word)
    const inTitle = quality(word, wordStem, entry.title)
    const inTerms = quality(word, wordStem, entry.terms)
    const inPackage = quality(word, wordStem, entry.package)
    const inDescription = quality(word, wordStem, entry.description)
    const best = max(
      inTitle * FIELD_WEIGHTS.title,
      inTerms * FIELD_WEIGHTS.terms,
      inPackage * FIELD_WEIGHTS.package,
      inDescription * FIELD_WEIGHTS.description
    )
    if (best > 0) matched += 1
    if (inTitle > 0) titleHits += 1
    total += best
    const strongTitleOrTerms = max(inTitle, inTerms) >= MATCH_QUALITY.stem
    strongInTitle &&= inTitle >= MATCH_QUALITY.stem
    atLeastPrefixInTitle &&= inTitle >= MATCH_QUALITY.prefix
    strongInTitleOrTerms &&= strongTitleOrTerms
    atLeastPrefixInTitleOrTerms &&= max(inTitle, inTerms) >= MATCH_QUALITY.prefix
    strongEverywhere &&= strongTitleOrTerms || max(inPackage, inDescription) >= MATCH_QUALITY.stem
  }

  // why: a symbol is found by its name; without this every symbol of a package would answer a search for the package
  if (matched < required || (isApi && titleHits === 0)) return undefined

  const titleExact = entry.titleCompacts.includes(queryCompact) || (doc.kind === 'library' && entry.packageCompacts.includes(queryCompact))
  const termExact = entry.termPhrases.includes(words.join(' '))
  let score = total / words.length + KIND_PRIOR[doc.kind]
  if (titleExact) score += BONUSES.titleExact
  if (startsWithWords(entry.title, words)) score += BONUSES.titleStart
  if (titleHits === words.length) score += (BONUSES.titleCoverage * titleHits) / entry.title.words.length
  if (termExact) score += BONUSES.termExact

  let strength: number
  if (isApi) {
    strength = titleExact ? 4 : strongInTitle ? 3 : atLeastPrefixInTitle ? 2 : 1
  } else {
    strength = titleExact || termExact || strongInTitleOrTerms ? 4 : strongEverywhere ? 3 : atLeastPrefixInTitleOrTerms ? 2 : 1
  }
  if (matched < words.length) strength = 1

  return {
    href: toHref(doc.url, doc.anchor),
    title: doc.title,
    kind: doc.kind,
    context: isApi ? doc.package : doc.description,
    package: doc.package,
    group: KIND_GROUP[doc.kind],
    strength,
    score,
  }
}

/**
 * Score one section of a document against the query, or reject it. A
 * section is found by its heading; its document's title and package may
 * supply the remaining words, so "nexus security" finds the Security
 * section of the Nexus page.
 *
 * @param entry - The prepared parent document
 * @param section - The prepared section
 * @param words - Normalized query words
 * @param queryCompact - The query as one run of letters and digits
 * @param required - How many query words must match for the section to count
 * @returns The section's result, or undefined when it does not match
 */
function scoreSection(
  entry: PreparedDocument,
  section: PreparedSection,
  words: string[],
  queryCompact: string,
  required: number
): SearchResult | undefined {
  let total = 0
  let matched = 0
  let headingHits = 0
  let strongInHeading = true

  for (const word of words) {
    const wordStem = stem(word)
    const inHeading = quality(word, wordStem, section.field)
    const inParent = max(quality(word, wordStem, entry.title), quality(word, wordStem, entry.package))
    const best = max(inHeading * FIELD_WEIGHTS.section, inParent * FIELD_WEIGHTS.package)
    if (best > 0) matched += 1
    if (inHeading > 0) headingHits += 1
    strongInHeading &&= inHeading >= MATCH_QUALITY.stem
    total += best
  }

  if (matched < required || headingHits === 0) return undefined

  const headingExact = section.compact === queryCompact
  let score = total / words.length + KIND_PRIOR[entry.doc.kind] / 2
  if (headingExact) score += BONUSES.titleExact
  if (headingHits === words.length) score += (BONUSES.titleCoverage * headingHits) / section.field.words.length

  return {
    href: toHref(entry.doc.url, section.anchor),
    title: section.title,
    kind: entry.doc.kind,
    context: entry.doc.title,
    package: entry.doc.package,
    group: 'sections',
    strength: matched < words.length ? 1 : headingExact ? 4 : strongInHeading && headingHits === words.length ? 3 : 2,
    score,
  }
}

/**
 * Every result for the query, deduplicated by destination, with each
 * destination's best-scoring result kept.
 *
 * @param documents - The loaded search documents
 * @param words - Normalized query words
 * @param required - How many query words must match
 * @returns Results in no particular order
 */
function collect(documents: readonly SearchDocument[], words: string[], required: number): SearchResult[] {
  const queryCompact = words.join('')
  const byHref: Record<string, SearchResult> = {}
  const keep = (result: SearchResult | undefined): void => {
    if (!result) return
    const existing = byHref[result.href]
    if (!existing || compareResults(result, existing) < 0) byHref[result.href] = result
  }
  for (const entry of prepare(documents)) {
    keep(scoreDocument(entry, words, queryCompact, required))
    for (const section of entry.sections) keep(scoreSection(entry, section, words, queryCompact, required))
  }
  return values(byHref)
}

/**
 * Order two results within a group: stronger first, then higher score, then
 * alphabetically by destination so equal results always list alike.
 *
 * @param a - One result
 * @param b - Another result
 * @returns Negative when `a` lists first
 */
function compareResults(a: SearchResult, b: SearchResult): number {
  return b.strength - a.strength || b.score - a.score || a.href.localeCompare(b.href)
}

/**
 * Order the packages group one package at a time, so a package with many
 * matching entry points cannot push another package out of view.
 *
 * Each matching package is listed once first, represented by its main
 * page: the place a reader finds the rest. An entry point represents it
 * instead when the package page does not match, or when the reader typed
 * that entry point's import path. Representatives are ordered strongest
 * first, a package page before an entry point of equal strength. The
 * remaining entry points follow, strongest first.
 *
 * @param sorted - The group's results, strongest first
 * @param queryCompact - The query as one run of letters and digits
 * @returns The same results in listing order
 */
function orderPackages(sorted: SearchResult[], queryCompact: string): SearchResult[] {
  const representatives: SearchResult[] = []
  const chosen = createSet<SearchResult>()
  const seenPackages = createSet<string>()
  for (const result of sorted) {
    const name = result.package ?? result.href
    if (seenPackages.has(name)) continue
    seenPackages.add(name)
    const typedPath = result.kind === 'submodule' && compact(result.title) === queryCompact
    const landing = sorted.find((candidate) => candidate.kind === 'library' && (candidate.package ?? candidate.href) === name)
    const representative = typedPath || !landing ? result : landing
    representatives.push(representative)
    chosen.add(representative)
  }
  representatives.sort(
    (a, b) => b.strength - a.strength || (b.kind === 'library' ? 1 : 0) - (a.kind === 'library' ? 1 : 0) || compareResults(a, b)
  )
  return [...representatives, ...sorted.filter((result) => !chosen.has(result))]
}

/**
 * Search the index deterministically and group the answer by kind of
 * destination.
 *
 * Every query word must match a whole word of the result, the start of one,
 * the same word with another ending, or (for words of four letters or more)
 * the inside of one, in the title, keywords, package name or description; a
 * symbol must match by name and a section by heading. Stop words are
 * ignored. When nothing contains every word of a query of three words or
 * more, the answer lists what contains all but one, and says so.
 *
 * Groups are ordered by their strongest result, ties going to the broader
 * destination: packages, guides, articles and pages, sections, then API.
 * So a reader typing a concept meets the package and guide about it first,
 * and a reader typing a symbol's exact name meets the symbol first.
 *
 * @param documents - The loaded search documents
 * @param query - Raw user query
 * @param options - Groups to list in full
 * @returns The grouped answer; empty groups are omitted
 *
 * @example
 * ```typescript
 * const answer = searchGrouped(documents, 'changelog')
 * answer.groups[0].id // 'packages', led by @hyperfrontend/versioning
 * ```
 */
export function searchGrouped(documents: readonly SearchDocument[], query: string, options: SearchOptions = {}): SearchAnswer {
  const words = queryWords(query)
  if (words.length === 0) return { groups: [], total: 0, partial: false }

  let results = collect(documents, words, words.length)
  let partial = false
  if (results.length === 0 && words.length >= 3) {
    results = collect(documents, words, words.length - 1)
    partial = results.length > 0
  }

  const expanded = createSet(options.expanded ?? [])
  const groups = SEARCH_GROUP_IDS.map((id) => {
    const sorted = results.filter((result) => result.group === id).sort(compareResults)
    const members = id === 'packages' ? orderPackages(sorted, words.join('')) : sorted
    return {
      id,
      label: SEARCH_GROUP_LABELS[id],
      results: expanded.has(id) ? members : members.slice(0, SEARCH_GROUP_LIMITS[id]),
      total: members.length,
    }
  })
    .filter((group) => group.total > 0)
    .sort((a, b) => b.results[0].strength - a.results[0].strength || SEARCH_GROUP_IDS.indexOf(a.id) - SEARCH_GROUP_IDS.indexOf(b.id))

  return { groups, total: results.length, partial }
}

/**
 * Search the index and list the answer as one ranked list: the groups of
 * {@link searchGrouped} in order, each in full, cut at `limit`.
 *
 * @param documents - The loaded search documents
 * @param query - Raw user query
 * @param limit - Maximum results to return
 * @returns Ranked results, the strongest group first
 *
 * @example
 * ```typescript
 * search(documents, 'createBroker', 1)[0].href // '/docs/libraries/nexus/#api-createBroker'
 * ```
 */
export function search(documents: readonly SearchDocument[], query: string, limit = 20): SearchResult[] {
  return searchGrouped(documents, query, { expanded: SEARCH_GROUP_IDS })
    .groups.flatMap((group) => group.results)
    .slice(0, limit)
}
