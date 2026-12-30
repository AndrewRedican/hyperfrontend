import type { TypeDocOutput } from '@/components/api-reference'
import { ApiLinkProvider, CopyButton } from '@/components/api-reference'
import { entryModel, folderEntries, mirrorPage } from '@/components/api-reference/api-entries'
import { collectModules } from '@/components/api-reference/api-exports'
import { hasPlatformDeclarations, mirrorTable, runtimeName } from '@/components/api-reference/api-isomorphic'
import { EntryPointList, entryPointLinks } from '@/components/api-reference/entry-points'
import { PlatformImport } from '@/components/api-reference/platform-notes'
import { RuntimeProvider } from '@/components/api-reference/runtime-context'
import {
  ENTRY_POINTS_ANCHOR,
  hasScopedApiReference,
  ScopedApiReference,
  scopedReferenceSections,
} from '@/components/api-reference/scoped-api-reference'
import { Breadcrumb } from '@/components/breadcrumb'
import { DocumentShell } from '@/components/document/document-shell'
import { H2 } from '@/components/heading-with-anchor'
import { packageAccentHue } from '@/components/package/package-accents'
import { PageAccent } from '@/components/page-accent'
import { ReadmeContent } from '@/components/readme-content'
import { removeBadges, transformLinks } from '@/lib/content'
import { getLibraryApi, getSubmoduleLead, getSubmoduleReadme, getApiLinkIndex } from '@/lib/docs-loader'
import { documentSubject } from '@/lib/document-model'
import { hasSubmoduleCounterpart, NO_SUBMODULE_README } from '@/lib/document-sources'
import { markdownToHtml } from '@/lib/markdown'
import { extractMermaidBlocks } from '@/lib/mermaid-utils'
import { extractMarkdownSections } from '@/lib/slug'
import Link from 'next/link'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

interface SubmoduleDocPageProps {
  /** Library URL slug (e.g., 'versioning'). */
  librarySlug: string
  /** Full npm package name (e.g., '@hyperfrontend/versioning'). */
  packageName: string
  /** Submodule subpath (e.g., 'commits/parse'). */
  submodulePath: string
}

/**
 * Renders a documentation page for one secondary entrypoint of a library.
 *
 * Layout: breadcrumb → back link → import header → README (or stub when missing)
 * → scoped API reference. The page degrades gracefully: a missing README renders
 * a one-line placeholder rather than a 404, so the import header and embedded API
 * reference remain available.
 *
 * A page can also be a README folder that is no entry point of the package. It has
 * nothing to import and no reference, so it shows its README and the entry points
 * inside the folder, or the platform entries it is the shared page of (`folderEntries`).
 * Whether the subpath is an entry point is read from the API bundle, which
 * `generate-docs` fails to write when an exported entry has no module.
 * @param props - Component props.
 * @param props.librarySlug - Library URL slug.
 * @param props.packageName - npm package name.
 * @param props.submodulePath - Submodule subpath identifying the secondary entrypoint.
 * @example
 * <SubmoduleDocPage librarySlug="versioning" packageName="@hyperfrontend/versioning" submodulePath="commits/parse" />
 */
export async function SubmoduleDocPage({ librarySlug, packageName, submodulePath }: SubmoduleDocPageProps) {
  const importPath = `${packageName}/${submodulePath}`
  const importStatement = `import {} from '${importPath}'`
  const libraryHref = `/docs/libraries/${librarySlug}/`
  const apiData = getLibraryApi(librarySlug) as TypeDocOutput | null
  const readmeContent = getSubmoduleReadme(librarySlug, submodulePath)
  // why: a platform's entry point of a mirrored entry keeps its page, which renders the shared reference with its own runtime chosen
  const mirror = apiData === null ? null : mirrorPage(apiData, packageName, submodulePath)
  const model = apiData === null ? null : entryModel(apiData, packageName, mirror?.shared ?? submodulePath)
  const mirrors = model?.module.mirrors
  const describeEntry = (subpath: string) => getSubmoduleLead(librarySlug, subpath)
  // why: a platform's folder, such as `browser`, lists that platform's entry points, which each render the shared reference
  const below = model ? model.children : apiData === null ? [] : folderEntries(collectModules(apiData, true), packageName, submodulePath)
  const entries = entryPointLinks(below, packageName, libraryHref, describeEntry)

  let readmeHtml: string | null = null
  let readmeDiagrams: ReturnType<typeof extractMermaidBlocks>['diagrams'] = []
  let sections: ReturnType<typeof extractMarkdownSections> = []

  if (readmeContent) {
    let processed = removeBadges(readmeContent)
    processed = transformLinks(processed, { librarySlug, submodulePath })
    const extracted = extractMermaidBlocks(processed)
    readmeDiagrams = extracted.diagrams
    readmeHtml = await markdownToHtml(extracted.processedContent)
    sections = extractMarkdownSections(extracted.processedContent)
  }

  const hasApi = hasScopedApiReference(model)
  // why: the reference's sections are server-rendered anchors, but its symbols are not; the index offers the way in and the reference's own listing takes over from there
  if (hasApi) sections.push(...scopedReferenceSections(model))
  else if (model === null && entries.length > 0) sections.push({ title: 'Entry points', anchor: ENTRY_POINTS_ANCHOR, level: 2 })
  const pageSymbols = hasApi
    ? fromEntries(model.own.flatMap((node) => [node.name, ...(node.exportAliases ?? [])]).map((name) => [name, true as const]))
    : undefined

  return (
    <>
      {/* why: an entry point is a page of its package, so it carries the same hue the package's own page does */}
      <PageAccent hue={packageAccentHue(packageName)} />
      <RuntimeProvider table={apiData === null ? [] : mirrorTable(apiData)} initialRuntime={mirror?.runtime}>
        <DocumentShell
          // why: the counterpart is written only for some pages, and actions that would fetch one it does not have must not be offered
          descriptor={
            hasSubmoduleCounterpart(librarySlug, submodulePath, packageName)
              ? {
                  route: `/docs/libraries/${librarySlug}/${submodulePath}`,
                  title: importPath,
                  subject: documentSubject('submodule', importPath),
                  kind: 'submodule',
                }
              : undefined
          }
          sections={sections}
        >
          <Breadcrumb />

          <div className="mb-6">
            <Link href={`/docs/libraries/${librarySlug}`} className="text-sm text-primary-600 hover:underline dark:text-primary-400">
              ← Back to {packageName}
            </Link>
          </div>

          {mirror && (
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
              The {runtimeName(mirror.runtime)} entry point of an isomorphic API, documented once for every platform
              {mirror.shared === '' ? ' on the ' : ' at '}
              <Link
                href={mirror.shared === '' ? libraryHref : `${libraryHref}${mirror.shared}/`}
                className="text-primary-600 hover:underline dark:text-primary-400"
              >
                {mirror.shared === '' ? `${packageName} page` : `${packageName}/${mirror.shared}`}
              </Link>
              .
            </p>
          )}

          {/* why: an isomorphic entry is imported from each platform's own entry point, so its header offers each */}
          {mirrors && (
            <PlatformImport mirrors={mirrors} initialRuntime={mirror?.runtime} isomorphic={hasPlatformDeclarations(model.module)} />
          )}

          {/* why: only an entry point is imported; a folder that is none has no specifier to copy */}
          {model && !mirrors && (
            <div className="mb-6 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-lg flex items-center justify-between gap-4">
              <code className="font-mono text-sm font-semibold text-slate-900 dark:text-white truncate">{importPath}</code>
              <CopyButton text={importStatement} size="sm" />
            </div>
          )}

          {readmeHtml ? (
            <ReadmeContent html={readmeHtml} mermaidDiagrams={readmeDiagrams} />
          ) : (
            <p className="text-sm italic text-slate-500 dark:text-slate-400 mb-6">{NO_SUBMODULE_README}</p>
          )}

          {hasApi && (
            <ApiLinkProvider index={getApiLinkIndex(librarySlug, packageName)} currentPackage={packageName} pageSymbols={pageSymbols}>
              <ScopedApiReference model={model} packageName={packageName} libraryHref={libraryHref} entries={entries} />
            </ApiLinkProvider>
          )}

          {model === null && entries.length > 0 && (
            <>
              <H2
                id={ENTRY_POINTS_ANCHOR}
                className="text-xl font-bold text-slate-900 dark:text-white mb-4 mt-8 pt-4 border-t border-slate-200 dark:border-slate-700"
              >
                Entry points
              </H2>
              <EntryPointList entries={entries} parent={importPath} />
            </>
          )}
        </DocumentShell>
      </RuntimeProvider>
    </>
  )
}
