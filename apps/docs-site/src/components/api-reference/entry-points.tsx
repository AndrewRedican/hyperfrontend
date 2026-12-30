import type { ApiModule } from './api-exports'
import { moduleSubpath } from './api-entries'

/** One entry point listed on the page of the folder or entry above it. */
export interface EntryPointLink {
  /** The entry's module */
  module: ApiModule
  /** Its page, trailing slash included */
  href: string
  /** What it is for, in one sentence: its README's lead, else its `@module` description */
  description: string
}

/**
 * The entry points below a folder or an entry, each linked to its page, from a package's modules.
 *
 * @param modules - The modules below, from `modulesBelow`
 * @param packageName - The package's npm name
 * @param libraryHref - The package's landing page, trailing slash included
 * @param describe - The README lead of an entry, by subpath, or null when it has none
 * @returns The links in module order
 */
export function entryPointLinks(
  modules: ApiModule[],
  packageName: string,
  libraryHref: string,
  describe: (subpath: string) => string | null
): EntryPointLink[] {
  return modules.map((module) => {
    const subpath = moduleSubpath(packageName, module.name)
    return { module, href: `${libraryHref}${subpath}/`, description: describe(subpath) ?? module.description }
  })
}

/** Props for {@link EntryPointList}. */
interface EntryPointListProps {
  /** The entries to list */
  entries: EntryPointLink[]
  /** The import specifier of the folder or entry they sit below, which each label is shown relative to */
  parent: string
}

/**
 * The list of entry points below a folder or an entry: each import specifier, the part the page's
 * own shares muted, linked to its page, with what it is for.
 * @param props - See {@link EntryPointListProps}.
 * @param props.entries - The entries to list
 * @param props.parent - The import specifier they sit below
 * @returns The list
 */
export function EntryPointList({ entries, parent }: EntryPointListProps) {
  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800 mb-6">
      {entries.map(({ module, href, description }) => (
        <li key={module.name} className="py-2 text-sm flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <a href={href} className="font-mono text-primary-600 hover:underline dark:text-primary-400 break-all">
            {module.name.startsWith(`${parent}/`) ? (
              <>
                <span className="text-slate-400 dark:text-slate-500">{parent}/</span>
                {module.name.slice(parent.length + 1)}
              </>
            ) : (
              module.name
            )}
          </a>
          {description && <span className="min-w-0 flex-1 basis-64 text-slate-600 dark:text-slate-400">{description}</span>}
        </li>
      ))}
    </ul>
  )
}
