import type { TypeDocOutput } from '@/components/api-reference'
import type { PackageFacts } from '@/lib/package-facts'
import { ApiLinkProvider, ApiReference } from '@/components/api-reference'
import { entryModel, mirrorPage } from '@/components/api-reference/api-entries'
import { hasPlatformDeclarations, mirrorTable } from '@/components/api-reference/api-isomorphic'
import { EntryPointList, entryPointLinks } from '@/components/api-reference/entry-points'
import { PlatformImport } from '@/components/api-reference/platform-notes'
import { RuntimeProvider } from '@/components/api-reference/runtime-context'
import { ENTRY_POINTS_ANCHOR } from '@/components/api-reference/scoped-api-reference'
import { Breadcrumb } from '@/components/breadcrumb'
import { DocumentShell } from '@/components/document/document-shell'
import { H1, H2, H3 } from '@/components/heading-with-anchor'
import { ArchitectureNote } from '@/components/package/architecture-note'
import { KeyFeatures } from '@/components/package/key-features'
import { packageAccentHue } from '@/components/package/package-accents'
import { PackageCapabilities } from '@/components/package/package-capabilities'
import { PackageMetadata } from '@/components/package/package-metadata'
import { packageTitle } from '@/components/package/package-name'
import { RelatedReading } from '@/components/package/related-reading'
import { PageAccent } from '@/components/page-accent'
import { changelogPathFor, changelogRouteFor } from '@/lib/changelog'
import { removeBadges, transformLinks } from '@/lib/content'
import { getLibraryReadme, getLibraryApi, getApiLinkIndex, getSubmoduleLead } from '@/lib/docs-loader'
import { documentSubject } from '@/lib/document-model'
import { getPackageDownloads } from '@/lib/downloads'
import { buildGuidesHref } from '@/lib/guide-filters'
import { getGuidesForPackage } from '@/lib/guides'
import { readKeyFeatures } from '@/lib/key-features'
import { markdownToHtml } from '@/lib/markdown'
import { extractMermaidBlocks } from '@/lib/mermaid-utils'
import { getPackageFacts } from '@/lib/package-facts'
import {
  ARCHITECTURE_LEVEL,
  ARCHITECTURE_SLUG,
  CAPABILITIES_SLOT,
  centreLede,
  KEY_FEATURES_SLOT,
  preparePackageReadme,
} from '@/lib/package-readme'
import { readSection, readSectionLink } from '@/lib/readme-sections'
import { buildRelatedReading } from '@/lib/related-reading'
import { sizeRouteOf } from '@/lib/size/slugs'
import { extractMarkdownSections } from '@/lib/slug'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { ReadmeContent } from './readme-content'

interface LibraryPageProps {
  title: string
  packageName: string
  slug: string
  category: 'core' | 'supporting' | 'utils' | 'plugin'
}

/**
 * Heading of the one section a library page ends on, and the id the document
 * index addresses it by. Held together because the index entry is pushed from
 * one place and the heading is rendered in another, and a page whose index
 * names a section that is not there is worse than a page with no index.
 */
const RELATED_READING_TITLE = 'Related reading'

/** @see {@link RELATED_READING_TITLE} */
const RELATED_READING_ANCHOR = 'related-reading'

/** Heading the moved architecture note keeps, matching the README's own. */
const ARCHITECTURE_TITLE = 'Architecture Highlights'

/** What a page assumes about a package the manifest has not covered yet. */
const NO_FACTS: PackageFacts = { license: '', version: '', isPrivate: false, compatibility: null, isomorphic: false, outputs: [] }

export async function LibraryDocPage({ title, packageName, slug, category }: LibraryPageProps) {
  const readme = getLibraryReadme(slug)
  const apiData = getLibraryApi(slug) as TypeDocOutput | null
  const rootModel = apiData === null ? null : entryModel(apiData, packageName, '')
  const rootMirrors = rootModel?.module.mirrors
  // why: the package page is the top of its entry points as an entry page is the top of those below it, so it lists them the same way, each linked, and a crawler reaches every entry page from it; a platform's page of an isomorphic entry is a view of the shared page and is left to the shared page the navigation lists
  const entryPoints =
    apiData === null || rootModel === null
      ? []
      : entryPointLinks(
          rootModel.children.filter((module) => mirrorPage(apiData, packageName, module.name.slice(packageName.length + 1)) === null),
          packageName,
          `${libraryDocRoute(slug, category)}/`,
          // why: an entry's README is found by the library's folder, which for a utility sits under `utils/`, as its route does
          (subpath) => getSubmoduleLead(libraryDocRoute(slug, category).slice('/docs/libraries/'.length), subpath)
        )
  const guides = getGuidesForPackage(packageName)
  // why: The same canonical destination the package README points at, so both entry points land on one filtered view
  const guidesHref = buildGuidesHref({ package: packageName })

  // why: every published library carries a README, so a page without one has a wrong slug or skipped docs generation, and a placeholder would hide that
  if (!readme) {
    throw createError(`No README found for library "${slug}": check the page's slug, and run docs generation`)
  }

  let processed = removeBadges(readme)
  processed = transformLinks(processed, { librarySlug: slug })

  const facts = getPackageFacts(packageName) ?? NO_FACTS
  const licenseHref = readSectionLink(processed, 'license')
  // why: a package withheld from the registry has no releases to list and no downloads to count, so neither pill is offered for one
  const changelogHref =
    facts.isPrivate || changelogPathFor(packageName) === null ? null : changelogRouteFor(libraryDocRoute(slug, category))
  const downloads = facts.isPrivate ? null : (getPackageDownloads(packageName)?.total ?? null)
  // why: a size page exists only for a package npm has, so a private one offers no pill
  const sizeHref = sizeRouteOf(packageName)
  const related = buildRelatedReading({ packageName, slug, readme: processed })

  // why: the run is drawn only for a section the parser could read, so a README stating its features some other way keeps the rendering it already had
  const features = await readKeyFeatures(processed)
  const architecture = readSection(processed, ARCHITECTURE_SLUG, ARCHITECTURE_LEVEL)
  const architectureHtml = architecture === null ? null : await markdownToHtml(architecture)
  const { title: readmeTitle, body } = preparePackageReadme(processed, {
    keyFeatures: features !== null,
    architecture: architectureHtml !== null,
  })

  // why: the one sentence between the showcase and the first section is centred like the visuals around it, on the page alone; the README and the search index keep it as written
  const { processedContent, diagrams } = extractMermaidBlocks(centreLede(body))

  const html = await markdownToHtml(processedContent)

  const sections = extractMarkdownSections(processedContent)
  if (architectureHtml !== null) {
    // why: the note moved to the end of the page, so its index entry moves with it rather than pointing back into the opening section it left
    sections.push({ title: ARCHITECTURE_TITLE, anchor: ARCHITECTURE_SLUG, level: 2 })
  }
  if (apiData) {
    // why: the reference is a section of this page with a server-rendered anchor, but its symbols are not; there are hundreds per package and they have their own filter, so the index offers the way in and stops there
    sections.push({ title: 'API Reference', anchor: 'api-reference', level: 2 })
  }
  // why: the last section of the page is a section of it, and a reader who has reached the reference and wants somewhere to go next should be able to jump there from the index rather than scrolling past every symbol to find out whether there is anything after them
  sections.push({ title: RELATED_READING_TITLE, anchor: RELATED_READING_ANCHOR, level: 2 })

  return (
    <>
      {/* why: a package's own hue tints the atmosphere behind its documentation, so moving between packages feels like moving between places rather than reloading one */}
      <PageAccent hue={packageAccentHue(packageName)} />
      <RuntimeProvider table={apiData === null ? [] : mirrorTable(apiData)}>
        <DocumentShell
          descriptor={{ route: libraryDocRoute(slug, category), title, subject: documentSubject('package', packageName), kind: 'package' }}
          sections={sections}
        >
          <Breadcrumb />

          <H1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            {packageTitle(readmeTitle ?? packageName)}
          </H1>

          <PackageMetadata
            packageName={packageName}
            facts={facts}
            licenseHref={licenseHref}
            changelogHref={changelogHref}
            sizeHref={sizeHref}
            downloads={downloads}
          />

          <div className="mt-6">
            <ReadmeContent
              html={html}
              mermaidDiagrams={diagrams}
              slots={{
                [CAPABILITIES_SLOT]: <PackageCapabilities compatibility={facts.compatibility} outputs={facts.outputs} />,
                ...(features === null ? {} : { [KEY_FEATURES_SLOT]: <KeyFeatures features={features} /> }),
              }}
            />
          </div>

          {architectureHtml !== null && <ArchitectureNote html={architectureHtml} title={ARCHITECTURE_TITLE} anchor={ARCHITECTURE_SLUG} />}

          {/* API Reference */}
          {apiData && (
            <section className="mt-12 border-t border-slate-200 pt-8 dark:border-slate-700">
              <H2 id="api-reference" className="text-2xl font-bold text-slate-900 dark:text-white mb-6">
                API Reference
              </H2>
              {rootMirrors !== undefined && (
                // why: a package whose root entry each platform imports from its own entry point says so where its entry pages do, above the reference, with the runtime the page's code follows
                <PlatformImport mirrors={rootMirrors} isomorphic={rootModel !== null && hasPlatformDeclarations(rootModel.module)} pin />
              )}
              {entryPoints.length > 0 && (
                <>
                  <H3 id={ENTRY_POINTS_ANCHOR} className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Entry points
                  </H3>
                  <EntryPointList entries={entryPoints} parent={packageName} />
                </>
              )}
              <ApiLinkProvider index={getApiLinkIndex(slug, packageName)} currentPackage={packageName}>
                <ApiReference data={apiData} />
              </ApiLinkProvider>
            </section>
          )}

          <RelatedReading
            anchor={RELATED_READING_ANCHOR}
            title={RELATED_READING_TITLE}
            entries={related}
            packageName={packageName}
            guidesHref={guidesHref}
            hasGuides={guides.length > 0}
          />
        </DocumentShell>
      </RuntimeProvider>
    </>
  )
}

/**
 * Route a library's documentation page is published at.
 *
 * Utility packages are namespaced under a shared umbrella and their pages
 * address them by the short slug, which is the same slug this component is
 * given.
 * @param slug - The library's URL slug as the page passes it
 * @param category - The library's category
 * @returns Site-relative route without a trailing slash
 */
function libraryDocRoute(slug: string, category: LibraryPageProps['category']): string {
  return category === 'utils' ? `/docs/libraries/utils/${slug}` : `/docs/libraries/${slug}`
}
