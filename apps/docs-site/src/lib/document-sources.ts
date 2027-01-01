import type { TypeDocOutput } from '@/components/api-reference/types'
import type { DocumentDescriptor, DocumentKind } from './document-model'
import type { NavItem } from './navigation'
import { findModule, folderEntries } from '@/components/api-reference/api-entries'
import { collectModules } from '@/components/api-reference/api-exports'
import { importPathsPhrase } from '@/components/api-reference/api-isomorphic'
import { entryPointLinks } from '@/components/api-reference/entry-points'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { entryPointsMarkdown, renderApiReferenceMarkdown } from './api-markdown'
import { getAllArticles } from './articles'
import { catalogueDocuments } from './catalogue-documents'
import { changelogRouteFor, changelogTitleFor, getChangelogMarkdown } from './changelog'
import { LIBRARIES, removeBadges, transformLinks } from './content'
import {
  getAcknowledgments,
  getLibraryApi,
  getLibraryArchitecture,
  getLibraryReadme,
  getLibraryRules,
  getManifest,
  getManifesto,
  getNodeSupport,
  getRegardingAi,
  getRootArchitecture,
  getSubmoduleLead,
  getSubmoduleReadme,
} from './docs-loader'
import { documentSubject } from './document-model'
import { DOWNLOADS_DOCUMENT, DOWNLOADS_SUMMARY } from './download-analytics/document'
import { getDownloadsMarkdown } from './downloads-page'
import { getGuide, getGuideIndex } from './guides'
import { libraryRoute } from './library-routes'
import { docsNavigation } from './navigation'

/**
 * One document in its canonical markdown form, paired with everything needed
 * to announce it.
 *
 * The `markdown` field carries exactly the text the HTML page is rendered
 * from, after the same badge stripping and link rewriting the page applies, so
 * the two representations cannot describe different documents. A page that
 * also renders an API reference from the package's TypeDoc bundle carries that
 * reference here too, rendered from the same bundle.
 */
export interface DocumentSource extends DocumentDescriptor {
  /** The document body, as the page renders it */
  markdown: string
  /** One line describing the document, for the `llms.txt` entry */
  summary: string
}

/**
 * Route prefix under which every library and submodule document lives.
 */
const LIBRARIES_PREFIX = '/docs/libraries/'

/**
 * What a secondary entry point's page says in place of a README it does not
 * have, repeated here so the counterpart reads the same.
 */
export const NO_SUBMODULE_README = 'This submodule does not yet have a written description.'

/** Each library's TypeDoc bundle, read once however many entry points share it. */
const apiBundles = createMap<string, TypeDocOutput | null>()

/**
 * Read a library's TypeDoc bundle, once.
 *
 * @param librarySlug - Library slug as the loader resolves it
 * @returns The bundle, or null when the library has no generated API
 */
function libraryApi(librarySlug: string): TypeDocOutput | null {
  const cached = apiBundles.get(librarySlug)
  if (cached !== undefined) return cached
  const api = getLibraryApi(librarySlug) as TypeDocOutput | null
  apiBundles.set(librarySlug, api)
  return api
}

/**
 * Append a rendered API reference to a document body.
 *
 * @param body - The document body
 * @param reference - The reference section, or null when the page renders none
 * @returns The body with the reference after it
 */
function withApiReference(body: string, reference: string | null): string {
  return reference === null ? body : `${body.trimEnd()}\n\n${reference}\n`
}

/**
 * Build one document source.
 *
 * @param route - Site-relative page route without a trailing slash
 * @param kind - What kind of document it is
 * @param title - The document's title
 * @param subjectName - Package name for packages and submodules, title otherwise
 * @param summary - One-line description for `llms.txt`
 * @param markdown - The document body
 * @returns The assembled source
 */
function source(route: string, kind: DocumentKind, title: string, subjectName: string, summary: string, markdown: string): DocumentSource {
  return { route, kind, title, subject: documentSubject(kind, subjectName), summary, markdown }
}

/** Where a submodule page's README is looked up from. */
interface SubmoduleCoordinates {
  /** Library slug as the page passes it, spanning two segments for utility packages */
  librarySlug: string
  /** Subpath of the secondary entry point beneath that library */
  submodulePath: string
}

/**
 * Split a submodule route into the coordinates its page passes to the loader.
 *
 * Utility packages are namespaced a level deeper than the rest, so their
 * library slug spans two segments (`utils/ui`) while every other library owns
 * one (`features`).
 *
 * @param route - Submodule route, e.g. `/docs/libraries/utils/ui/color`
 * @returns The library slug and the submodule subpath beneath it
 */
function splitSubmoduleRoute(route: string): SubmoduleCoordinates {
  const segments = route.slice(LIBRARIES_PREFIX.length).split('/')
  const depth = segments[0] === 'utils' ? 2 : 1
  return { librarySlug: segments.slice(0, depth).join('/'), submodulePath: segments.slice(depth).join('/') }
}

/**
 * Collect every library README and architecture document.
 *
 * @returns One source per document the manifest reports content for
 */
function collectLibraryDocuments(): DocumentSource[] {
  const documents: DocumentSource[] = []

  for (const library of getManifest()?.libraries ?? []) {
    const route = libraryRoute(library.slug, library.category)
    // why: utility pages address their content by the short slug their route carries, and the link rewriter has to resolve relative links the same way the page does
    const pageSlug = library.category === 'utils' ? library.slug.replace('-utils', '') : library.slug

    const readme = getLibraryReadme(library.slug)
    if (readme) {
      const api = libraryApi(library.slug)
      const reference = api === null ? null : renderApiReferenceMarkdown(api, { packageName: library.packageName })
      documents.push(
        source(
          route,
          'package',
          library.name,
          library.packageName,
          library.description || `Documentation for ${library.packageName}.`,
          withApiReference(transformLinks(removeBadges(readme), { librarySlug: pageSlug }), reference)
        )
      )
    }

    const architecture = getLibraryArchitecture(library.slug)
    if (architecture) {
      documents.push(
        source(
          `${route}/architecture`,
          'architecture',
          `${library.name} architecture`,
          library.packageName,
          `How ${library.packageName} is put together, and why.`,
          architecture
        )
      )
    }

    const rules = getLibraryRules(library.slug)
    if (rules) {
      documents.push(
        source(
          `${route}/rules`,
          'page',
          `${library.packageName} rule catalogue`,
          `the ${library.packageName} rule catalogue`,
          `Every rule ${library.packageName} ships, with its options and examples.`,
          rules
        )
      )
    }
  }

  return documents
}

/**
 * The markdown counterpart of a submodule page: its README, then its reference, or the list of
 * entry points below it for a folder that is no entry point, exactly as the page shows them.
 *
 * @param librarySlug - Library slug as the page passes it
 * @param submodulePath - The page's subpath beneath the library
 * @param packageName - The package's npm name
 * @returns The body, or null when the page shows neither a README nor a reference
 */
function submoduleBody(librarySlug: string, submodulePath: string, packageName: string): string | null {
  const readme = getSubmoduleReadme(librarySlug, submodulePath)
  const api = libraryApi(librarySlug)
  const libraryHref = `${LIBRARIES_PREFIX}${librarySlug}/`
  const describeEntry = (subpath: string) => getSubmoduleLead(librarySlug, subpath)
  const reference =
    api === null ? null : renderApiReferenceMarkdown(api, { packageName, subpath: submodulePath, libraryHref, describeEntry })
  const module = api === null ? undefined : findModule(collectModules(api), packageName, submodulePath)
  const isEntry = module !== undefined
  const below = api === null || isEntry ? [] : folderEntries(collectModules(api, true), packageName, submodulePath)
  const listing =
    below.length === 0
      ? null
      : ['## Entry points', '', ...entryPointsMarkdown(entryPointLinks(below, packageName, libraryHref, describeEntry))].join('\n')
  if (!readme && reference === null && listing === null) return null
  const importPath = `${packageName}/${submodulePath}`
  const body = readme ? transformLinks(removeBadges(readme), { librarySlug, submodulePath }) : NO_SUBMODULE_README
  // why: the page heads an entry with the specifier it is imported by, and a folder that is no entry point with none
  const importLine = module?.mirrors ? `Import from ${importPathsPhrase(module.mirrors)}.` : `Import from \`${importPath}\`.`
  return withApiReference(isEntry ? withImportLine(body, importLine) : body, reference ?? listing)
}

/**
 * A document body with the line naming the specifiers it is imported by, after its title.
 *
 * @param body - The document body
 * @param line - The sentence naming the specifiers
 * @returns The body with the line after its H1, or at its top when it has none
 */
function withImportLine(body: string, line: string): string {
  if (!body.startsWith('# ')) return `${line}\n\n${body}`
  const end = body.indexOf('\n')
  return end === -1 ? `${body}\n\n${line}` : `${body.slice(0, end)}\n\n${line}\n${body.slice(end)}`
}

/** Every submodule route the navigation lists, read once. */
let navigationRoutes: Set<string> | null = null

/**
 * Whether a submodule page publishes a markdown counterpart, the condition its page's
 * alternate link and document actions are offered on.
 *
 * Only pages the navigation lists are published, and of those the ones with a README or a
 * reference to show, which is exactly what {@link collectDocuments} writes.
 *
 * @param librarySlug - Library slug as the page passes it
 * @param submodulePath - The page's subpath beneath the library
 * @param packageName - The package's npm name
 * @returns True when `<route>.md` is written
 */
export function hasSubmoduleCounterpart(librarySlug: string, submodulePath: string, packageName: string): boolean {
  if (navigationRoutes === null) {
    const routes = createSet<string>()
    const walk = (items: NavItem[]): void => {
      for (const item of items) {
        if (item.href) routes.add(item.href)
        if (item.children) walk(item.children)
      }
    }
    walk(docsNavigation)
    navigationRoutes = routes
  }
  return (
    navigationRoutes.has(`${LIBRARIES_PREFIX}${librarySlug}/${submodulePath}`) &&
    submoduleBody(librarySlug, submodulePath, packageName) !== null
  )
}

/**
 * Walk the sidebar tree and collect every submodule page that has a README or a reference.
 *
 * The navigation is already the workspace's list of published entrypoints, and
 * a lint rule holds it against the packages, so reading it here means a new
 * entrypoint gets a machine-readable counterpart the moment it gets a page.
 *
 * @param items - Navigation items to walk
 * @param packageName - npm package of the nearest ancestor package node
 * @param documents - Accumulator
 */
function collectSubmoduleDocuments(items: NavItem[], packageName: string | undefined, documents: DocumentSource[]): void {
  for (const item of items) {
    const ownPackage = item.packageName ?? packageName
    const route = item.href

    // why: a package's own page, its architecture document and its rule catalogue are collected from the manifest, which knows their titles; everything else beneath a package is a secondary entrypoint
    if (
      route &&
      ownPackage &&
      !item.packageName &&
      route.startsWith(LIBRARIES_PREFIX) &&
      item.slug !== 'architecture' &&
      item.slug !== 'rules'
    ) {
      const { librarySlug, submodulePath } = splitSubmoduleRoute(route)
      const body = submoduleBody(librarySlug, submodulePath, ownPackage)
      if (body !== null) {
        const importPath = `${ownPackage}/${submodulePath}`
        documents.push(source(route, 'submodule', importPath, importPath, `The ${submodulePath} entry point of ${ownPackage}.`, body))
      }
    }

    if (item.children) {
      collectSubmoduleDocuments(item.children, ownPackage, documents)
    }
  }
}

/**
 * Collect every package's release history.
 *
 * Read from the same list and the same route rule the changelog pages are
 * routed by, so a package gets the counterpart with its first release, when
 * the versioning flow writes the file, and not before.
 *
 * @returns One source per documented package that has a changelog
 */
function collectChangelogDocuments(): DocumentSource[] {
  const documents: DocumentSource[] = []

  for (const library of LIBRARIES) {
    const markdown = getChangelogMarkdown(library.packageName)
    if (markdown) {
      documents.push(
        source(
          changelogRouteFor(`${LIBRARIES_PREFIX}${library.slug}`),
          'changelog',
          changelogTitleFor(library.packageName),
          library.packageName,
          `Every published release of ${library.packageName}, newest first.`,
          markdown
        )
      )
    }
  }

  return documents
}

/**
 * Collect every compiled guide.
 *
 * @returns One source per guide in the corpus
 */
function collectGuideDocuments(): DocumentSource[] {
  const documents: DocumentSource[] = []

  for (const entry of getGuideIndex()) {
    const guide = getGuide(entry.slug)
    if (guide) {
      documents.push(source(entry.route, 'guide', entry.title, entry.title, entry.problem, guide.content))
    }
  }

  return documents
}

/**
 * Collect every published article.
 *
 * @returns One source per article, newest first
 */
function collectArticleDocuments(): DocumentSource[] {
  return getAllArticles().map((article) =>
    source(`/articles/${article.slug}`, 'article', article.title, article.title, article.description, article.content)
  )
}

/** One workspace-root document the site republishes under its own route. */
interface RootDocument {
  /** Site-relative route it is published at */
  route: string
  /** Document title */
  title: string
  /** One line describing it, for the `llms.txt` entry */
  summary: string
  /** Loads the document, applying the site's link rewriting */
  load: () => string | null
}

/**
 * The workspace-root documents the site republishes, each with the route it is
 * published at and the loader that applies the site's link rewriting.
 *
 * `/docs/contributing` is deliberately absent. The workspace has a
 * CONTRIBUTING.md, but that page is written directly in TSX and says something
 * shorter than the file does. Publishing the file as that page's
 * machine-readable counterpart would hand a reader a different document from
 * the one they were looking at.
 */
const ROOT_DOCUMENTS: RootDocument[] = [
  {
    route: '/architecture',
    title: 'Architecture',
    summary: "How the three solutions and the focused libraries fit together, and where each solution's own architecture is described.",
    load: getRootArchitecture,
  },
  {
    route: '/docs/manifesto',
    title: 'Manifesto',
    summary: 'Why HyperFrontend exists, where it is going, and what it will not build.',
    load: getManifesto,
  },
  {
    route: '/docs/node-support',
    title: 'Node.js Support',
    summary: 'Which Node.js releases HyperFrontend packages support, when the floor rises, and how the policy is enforced.',
    load: getNodeSupport,
  },
  {
    route: '/docs/acknowledgments',
    title: 'Acknowledgments',
    summary: 'The people and projects HyperFrontend is built on.',
    load: getAcknowledgments,
  },
  {
    route: '/docs/regarding-ai',
    title: 'Regarding AI',
    summary: "HyperFrontend's position on AI-assisted development.",
    load: getRegardingAi,
  },
]

/**
 * Collect the workspace-root documents the site republishes.
 *
 * @returns One source per root document present in the workspace
 */
function collectRootDocuments(): DocumentSource[] {
  const documents: DocumentSource[] = []

  for (const { route, title, summary, load } of ROOT_DOCUMENTS) {
    const markdown = load()
    if (markdown) {
      documents.push(source(route, 'page', title, title, summary, markdown))
    }
  }

  return documents
}

/**
 * Collect the downloads page, whose counterpart is written from its data.
 *
 * The page is drawn from the download history and has no Markdown source to
 * republish, so its counterpart is written from that same history: the
 * figures the page leads with as tables, and the method, limits, sources and
 * thanks the page leaves to it.
 *
 * @returns The page's source, or nothing when no history has been collected
 */
function collectDownloadsDocument(): DocumentSource[] {
  const markdown = getDownloadsMarkdown()
  return markdown === null ? [] : [{ ...DOWNLOADS_DOCUMENT, summary: DOWNLOADS_SUMMARY, markdown }]
}

/**
 * Every document the site publishes in both HTML and markdown.
 *
 * The list is derived entirely from content that already exists: the docs
 * manifest, the sidebar tree, each package's changelog, the compiled guide
 * corpus, the article directory, and the workspace-root documents. Nothing here is a second list
 * to maintain, so a document cannot be published as a page without also being
 * addressable as markdown.
 *
 * Pages authored directly in TSX are deliberately absent. They have no
 * markdown source, and reconstructing one from the rendered output would
 * invent a second version of the same page that nobody edits. The downloads
 * page and the catalogues are drawn from data, and each counterpart is written
 * from the data its page lists.
 *
 * @returns Every markdown-backed document, route-sorted
 */
export function collectDocuments(): DocumentSource[] {
  const documents = [
    ...collectLibraryDocuments(),
    ...collectChangelogDocuments(),
    ...collectGuideDocuments(),
    ...collectArticleDocuments(),
    ...collectRootDocuments(),
    ...collectDownloadsDocument(),
  ]

  collectSubmoduleDocuments(docsNavigation, undefined, documents)
  documents.push(...catalogueDocuments(documents))

  return documents.sort((a, b) => a.route.localeCompare(b.route))
}
