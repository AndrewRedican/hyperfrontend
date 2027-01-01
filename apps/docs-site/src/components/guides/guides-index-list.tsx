'use client'

import type { GuideFilter } from '@/lib/guide-filters'
import type { GuideIndexEntry, GuidePackageOption } from '@/lib/guides'
import { GuideCard } from '@/components/guides/guide-card'
import { GuideFilterBar } from '@/components/guides/guide-filter-bar'
import { SuggestGuideLink } from '@/components/guides/suggest-guide-link'
import { HuedPackageMark } from '@/components/package/hued-package-mark'
import { GUIDE_AREAS, groupGuidesByArea } from '@/lib/guide-areas'
import { buildGuidesHref, filterGuides, GUIDE_FILTER_ALL, NO_GUIDE_FILTER, readGuideFilter } from '@/lib/guide-filters'
import { GUIDE_TYPE_GROUPS } from '@/lib/guide-labels'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useMemo } from 'react'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

interface GuidesIndexListProps {
  /** Every compiled guide's index entry */
  guides: GuideIndexEntry[]
  /** Every documented package, including those without guides yet */
  packageOptions: GuidePackageOption[]
}

/** The view a reader who arrives without a query string sees: the whole corpus, unnarrowed. */
const WHOLE_CORPUS: GuideFilter = NO_GUIDE_FILTER

/** How many guides an area shows in the unfiltered index before the rest are a link away: two rows of the grid on a wide screen. */
const AREA_PREVIEW = 4

/** How many package marks an area's heading carries before it stops. */
const AREA_MARK_LIMIT = 5

/**
 * Problem-first guide browser: a search over the corpus, chips and pills that
 * narrow it, and the results as a two-column grid of cards.
 *
 * Every facet lives in the URL rather than in component state, so a narrowed
 * view can be shared, bookmarked, linked from a package README, and walked
 * back through with the browser's own history. Browsing groups the corpus by
 * problem area, the question a reader arrives with, and the unfiltered index
 * shows the first few guides of each area with a link to the rest, so the
 * whole map fits in a few screens however large the corpus grows. Inside one
 * area the guides are split by document type, because a tutorial and a how-to
 * guide are different promises to the reader. A search flattens every split,
 * because relevance has already answered the question the grouping was there
 * to answer.
 * @param props - Component props
 * @param props.guides - Every compiled guide's index entry
 * @param props.packageOptions - Every documented package, including those without guides yet
 * @returns The rendered filterable guide list
 */
export function GuidesIndexList(props: GuidesIndexListProps) {
  return (
    // why: the facets live in the query string, and useSearchParams needs a boundary to stream past during the static build; the page as built is the whole corpus, so that is what the boundary shows until the link is read, and every guide is a link in the HTML a crawler fetches
    <Suspense fallback={<GuidesIndexView {...props} filter={WHOLE_CORPUS} />}>
      <RoutedGuidesIndex {...props} />
    </Suspense>
  )
}

/**
 * The guide browser narrowed to the view the current URL's query string names.
 * @param props - Component props
 * @param props.guides - Every compiled guide's index entry
 * @param props.packageOptions - Every documented package, including those without guides yet
 * @returns The browser for the URL's view
 */
function RoutedGuidesIndex(props: GuidesIndexListProps) {
  const searchParams = useSearchParams()
  // why: A fresh filter object per render would defeat the memo in the view, and the params only change on navigation
  const filter = useMemo(() => readGuideFilter(searchParams), [searchParams])
  return <GuidesIndexView {...props} filter={filter} />
}

interface GuidesIndexViewProps extends GuidesIndexListProps {
  /** The facets the view is narrowed to */
  filter: GuideFilter
}

/**
 * The guide browser narrowed to one view.
 * @param props - Component props
 * @param props.guides - Every compiled guide's index entry
 * @param props.packageOptions - Every documented package, including those without guides yet
 * @param props.filter - The facets the view is narrowed to
 * @returns The browser for that view
 */
function GuidesIndexView({ guides, packageOptions, filter }: GuidesIndexViewProps) {
  const presentTypes = useMemo(() => [...createSet(guides.map((guide) => guide.type))], [guides])
  const visible = useMemo(() => filterGuides(guides, filter), [guides, filter])

  // why: each facet's counts are taken over the view the other facets leave, so a chip says how many guides choosing it would show
  const areaCounts = useMemo(() => {
    const scope = filterGuides(guides, { ...filter, area: GUIDE_FILTER_ALL, query: '' })
    return GUIDE_AREAS.map((area) => ({ area, count: filterGuides(scope, { area: area.id }).length }))
  }, [guides, filter])
  const scopedPackageOptions = useMemo(() => {
    const scope = filterGuides(guides, { ...filter, package: GUIDE_FILTER_ALL, query: '' })
    return packageOptions.map((option) => ({
      ...option,
      guideCount: scope.filter((guide) => guide.packages.includes(option.packageName)).length,
    }))
  }, [guides, packageOptions, filter])

  const activePackage = filter.package === GUIDE_FILTER_ALL ? undefined : filter.package
  const narrowed = filter.area !== GUIDE_FILTER_ALL || filter.package !== GUIDE_FILTER_ALL || filter.type !== GUIDE_FILTER_ALL

  return (
    <div>
      <GuideFilterBar
        filter={filter}
        areaCounts={areaCounts}
        packageOptions={scopedPackageOptions}
        presentTypes={presentTypes}
        resultCount={visible.length}
        totalCount={guides.length}
      />

      <div className="mt-8">
        {visible.length === 0 ? (
          <EmptyGuides packageName={activePackage} query={filter.query} />
        ) : (
          <>
            {filter.query !== '' ? (
              <GuideGrid guides={visible} filter={filter} />
            ) : filter.area !== GUIDE_FILTER_ALL ? (
              GUIDE_TYPE_GROUPS.map((group) => {
                const inGroup = visible.filter((guide) => guide.type === group.value)
                return inGroup.length > 0 ? (
                  <GuideGroup key={group.value} title={group.heading} description={group.description} guides={inGroup} filter={filter} />
                ) : null
              })
            ) : (
              groupGuidesByArea(visible).map((group) => (
                <AreaSection
                  key={group.area.id}
                  group={group}
                  areaCount={areaCounts.find((entry) => entry.area.id === group.area.id)?.count ?? group.guides.length}
                  filter={filter}
                  preview={narrowed ? null : AREA_PREVIEW}
                />
              ))
            )}
            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-200 pt-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
              Not what you were looking for?
              <SuggestGuideLink packageName={activePackage} />
            </p>
          </>
        )}
      </div>
    </div>
  )
}

interface AreaSectionProps {
  /** The area and its guides */
  group: ReturnType<typeof groupGuidesByArea>[number]
  /** How many guides the area's own view holds, the ones overrides file here as well included */
  areaCount: number
  /** The view the section sits in */
  filter: GuideFilter
  /** How many guides to show before linking to the rest, or null to show them all */
  preview: number | null
}

/**
 * One problem area: its heading, the marks of the packages its guides are
 * about, and its guides. When the index is unfiltered the first few are cards
 * and the rest are a line of titles, so every guide stays a link on the page.
 * @param props - Component props
 * @param props.group - The area and its guides
 * @param props.areaCount - How many guides the area's own view holds
 * @param props.filter - The view the section sits in
 * @param props.preview - How many guides to show before linking to the rest
 * @returns The rendered area
 */
function AreaSection({ group, areaCount, filter, preview }: AreaSectionProps) {
  const { area, guides } = group
  const shown = preview === null ? guides : guides.slice(0, preview)
  const rest = guides.slice(shown.length)
  const areaHref = buildGuidesHref({ ...filter, area: area.id })
  const marks = [...createSet(guides.map((guide) => guide.packages[0]))].slice(0, AREA_MARK_LIMIT)
  const headingId = `guide-area-${area.id}`

  return (
    <section className="mb-10" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <Link href={areaHref} className="hover:text-primary-600 dark:hover:text-primary-400">
            {area.title}
          </Link>
          <span className="text-sm font-normal text-slate-500 dark:text-slate-400">{areaCount}</span>
        </h2>
        <span className="flex items-center gap-1.5" aria-hidden="true">
          {marks.map((packageName) => (
            <HuedPackageMark key={packageName} packageName={packageName} className="h-4 w-4" />
          ))}
        </span>
      </div>
      <div className="mt-4">
        <GuideGrid guides={shown} filter={filter} />
      </div>
      {rest.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={`More guides in ${area.title}`}>
          {rest.map((guide) => (
            <li key={guide.slug}>
              <Link
                href={guide.route}
                className="text-slate-700 hover:text-primary-600 hover:underline dark:text-slate-300 dark:hover:text-primary-400"
              >
                {guide.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {shown.length < areaCount ? (
        <Link
          href={areaHref}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-primary-600 hover:underline dark:text-primary-400"
        >
          All {areaCount} guides in this area
          <span className="sr-only">: {area.title}</span>
          <span aria-hidden="true">→</span>
        </Link>
      ) : null}
    </section>
  )
}

interface EmptyGuidesProps {
  /** npm package the view is narrowed to, when it is narrowed to one */
  packageName?: string
  /** The words the reader searched for, when they searched */
  query: string
}

function EmptyHeading({ packageName, query }: EmptyGuidesProps) {
  if (query) {
    return (
      <>
        Nothing here matches <span className="font-mono text-base">{query}</span>
      </>
    )
  }
  if (packageName) {
    return (
      <>
        There are no guides for <code className="font-mono text-base">{packageName}</code> yet
      </>
    )
  }
  return <>No guides match this view yet</>
}

function EmptyAdvice({ packageName, query }: EmptyGuidesProps) {
  if (query) {
    return <>Try fewer words, or clear the filters and browse the whole corpus.</>
  }
  if (packageName) {
    return <>Guides are written from problems people actually hit. Tell us what you are trying to do and it becomes the next one.</>
  }
  return <>Try a different type or package, or tell us what you were hoping to find.</>
}

function EmptyGuides({ packageName, query }: EmptyGuidesProps) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
        <EmptyHeading packageName={packageName} query={query} />
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
        <EmptyAdvice packageName={packageName} query={query} />
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <SuggestGuideLink packageName={packageName} variant="button" label="Request a guide" />
        <Link
          href={buildGuidesHref()}
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-slate-600 hover:underline dark:text-slate-400"
        >
          Browse every guide
        </Link>
      </div>
    </div>
  )
}

interface GuideGridProps {
  /** Guides to lay out */
  guides: GuideIndexEntry[]
  /** The view the cards sit in */
  filter: GuideFilter
}

function GuideGrid({ guides, filter }: GuideGridProps) {
  // why: The docs sidebar claims the content column back at lg, so two columns only fit either side of that breakpoint
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
      {guides.map((guide) => (
        <GuideCard key={guide.slug} guide={guide} filter={filter} />
      ))}
    </div>
  )
}

interface GuideGroupProps {
  /** Group heading */
  title: string
  /** One-line group description */
  description: string
  /** Guides in this group */
  guides: GuideIndexEntry[]
  /** The view the cards sit in */
  filter: GuideFilter
}

function GuideGroup({ title, description, guides, filter }: GuideGroupProps) {
  return (
    <section className="mb-10">
      <h2 className="text-xl font-bold text-slate-900 dark:text-white">
        {title}
        <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">{guides.length}</span>
      </h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>
      <div className="mt-4">
        <GuideGrid guides={guides} filter={filter} />
      </div>
    </section>
  )
}
