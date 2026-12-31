/**
 * Writes each catalogue's Markdown counterpart from the documents it lists.
 *
 * @module lib/catalogue-documents
 */

import type { Catalogue } from './catalogues'
import type { DocumentSource } from './document-sources'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { getAllArticles } from './articles'
import { ARTICLES_CATALOGUE, GUIDES_CATALOGUE, LIBRARIES_CATALOGUE, UTILS_CATALOGUE } from './catalogues'
import { documentSubject } from './document-model'
import { ECOSYSTEM_ALTITUDES, ecosystemAltitude, ecosystemRank } from './ecosystem'
import { groupGuidesByArea } from './guide-areas'
import { GUIDE_TYPE_GROUPS } from './guide-labels'
import { getGuideIndex } from './guides'

/**
 * A catalogue as a document: its title, its description, and the sections that list what it holds.
 *
 * @param catalogue - The route, title and description the catalogue's page declares
 * @param sections - Its body, each section already written
 * @returns The catalogue as a document to publish beside its page
 */
function catalogueSource(catalogue: Catalogue, sections: string[]): DocumentSource {
  return {
    route: catalogue.route,
    kind: 'page',
    title: catalogue.title,
    subject: documentSubject('page', catalogue.title),
    summary: catalogue.description,
    markdown: [`# ${catalogue.title}`, catalogue.description, ...sections].join('\n\n'),
  }
}

/**
 * One list item per document, linking its page and saying what it covers.
 *
 * @param documents - The documents listed, in the order the page lists them
 * @returns The list, one line per document
 */
function listOf(documents: readonly DocumentSource[]): string {
  return documents.map((document) => `- [${document.subject}](${document.route}): ${document.summary}`).join('\n')
}

/**
 * The packages at one altitude, in the order the library index presents the ecosystem.
 *
 * @param documents - Every collected document
 * @param altitude - The altitude to take
 * @returns The altitude's package documents, in ecosystem order
 */
function packagesAt(documents: readonly DocumentSource[], altitude: keyof typeof ECOSYSTEM_ALTITUDES): DocumentSource[] {
  return documents
    .filter((document) => document.kind === 'package' && ecosystemAltitude(document.subject) === altitude)
    .sort((a, b) => ecosystemRank(a.subject) - ecosystemRank(b.subject))
}

/** Each document type's singular label, as a guide's line names it. */
const TYPE_LABEL = createMap(GUIDE_TYPE_GROUPS.map((group): [string, string] => [group.value, group.chip.replace(/s$/, '')]))

/**
 * The guides catalogue, grouped by problem area in the order its page shows them, every guide
 * listed in full and once, under its own area, with its document type.
 *
 * @returns The catalogue's source
 */
function guidesCatalogue(): DocumentSource {
  return catalogueSource(
    GUIDES_CATALOGUE,
    groupGuidesByArea(getGuideIndex()).flatMap(({ area, guides }) => [
      `## ${area.title}`,
      guides
        .map((guide) => `- [${guide.title}](${guide.route}) (${TYPE_LABEL.get(guide.type) ?? guide.type}): ${guide.problem}`)
        .join('\n'),
    ])
  )
}

/**
 * The articles catalogue, newest first, each with the day it was published.
 *
 * @returns The catalogue's source
 */
function articlesCatalogue(): DocumentSource {
  return catalogueSource(ARTICLES_CATALOGUE, [
    getAllArticles()
      .map((article) => `- [${article.title}](${ARTICLES_CATALOGUE.route}/${article.slug}) (${article.date}): ${article.description}`)
      .join('\n'),
  ])
}

/**
 * The catalogues whose pages list other documents, each written from the documents it lists so
 * its counterpart holds exactly what its page does.
 *
 * Like the downloads page, a catalogue has no Markdown source of its own: it is drawn from data,
 * and its counterpart is written from the same data. The packages are read from the documents
 * already collected, so a package is listed exactly when its own counterpart is written.
 *
 * @param documents - Every other collected document
 * @returns The guides, articles, libraries and utilities catalogues
 * @example
 * ```typescript
 * catalogueDocuments(documents).map((document) => document.route)
 * // ['/docs/guides', '/articles', '/docs/libraries', '/docs/libraries/utils']
 * ```
 */
export function catalogueDocuments(documents: readonly DocumentSource[]): DocumentSource[] {
  return [
    guidesCatalogue(),
    articlesCatalogue(),
    catalogueSource(LIBRARIES_CATALOGUE, [
      `## ${ECOSYSTEM_ALTITUDES.solution.heading}`,
      ECOSYSTEM_ALTITUDES.solution.description,
      listOf(packagesAt(documents, 'solution')),
      `## ${ECOSYSTEM_ALTITUDES.library.heading}`,
      ECOSYSTEM_ALTITUDES.library.description,
      listOf(packagesAt(documents, 'library')),
      `## ${ECOSYSTEM_ALTITUDES.utility.heading}`,
      `[${UTILS_CATALOGUE.title}](${UTILS_CATALOGUE.route}): ${UTILS_CATALOGUE.description}`,
      listOf(packagesAt(documents, 'utility')),
    ]),
    catalogueSource(UTILS_CATALOGUE, [listOf(packagesAt(documents, 'utility'))]),
  ]
}
