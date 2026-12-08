import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { LIBRARIES } from '@/lib/content'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/**
 * Where each published package's size analysis lives on the site.
 *
 * A size page is addressed by the package name without its scope, the one
 * name that is a single path segment for every published package; a library's
 * docs slug may hold a slash (`utils/data`). Read at build time from the
 * repository, so a package whose manifest is private, which npm never had,
 * gets no page.
 */

/** The workspace root, two directories above the site. */
const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/** Where every size page sits. */
export const SIZES_ROUTE = '/docs/sizes'

/** A package with a size page. */
export interface SizeSlug {
  /** The page's segment: the package name without its scope. */
  readonly slug: string
  /** The package's full name. */
  readonly packageName: string
  /** The library's display name. */
  readonly name: string
}

/** A manifest, as far as the mapping reads it. */
interface Manifest {
  /** Whether the package is withheld from the registry. */
  readonly private?: unknown
}

/**
 * Whether the manifest beside a README withholds its package from npm.
 *
 * @param readmePath - The README's workspace-relative path
 * @returns True for a private manifest; false where none is found
 */
function isPrivatePackage(readmePath: string): boolean {
  const manifest = join(WORKSPACE_ROOT, dirname(readmePath), 'package.json')
  return existsSync(manifest) && (parse(readFileSync(manifest, 'utf8')) as Manifest).private === true
}

/**
 * Every published package with a size page, in the order the site lists libraries.
 *
 * @returns The packages, each with its page's segment
 */
export function sizeSlugs(): SizeSlug[] {
  return LIBRARIES.filter((library) => !isPrivatePackage(library.readmePath)).map((library) => ({
    slug: library.packageName.slice(library.packageName.indexOf('/') + 1),
    packageName: library.packageName,
    name: library.name,
  }))
}

/**
 * The size page of a package, where it has one.
 *
 * @param packageName - The package's full name
 * @returns The page's route without a trailing slash, or null for a package without one
 */
export function sizeRouteOf(packageName: string): string | null {
  const found = sizeSlugs().find((entry) => entry.packageName === packageName)
  return found === undefined ? null : `${SIZES_ROUTE}/${found.slug}`
}

/**
 * The route of the size index and of every size page, for the sitemap.
 *
 * @returns Site-relative routes without a trailing slash
 */
export function getSizeRoutes(): string[] {
  return [SIZES_ROUTE, ...sizeSlugs().map((entry) => `${SIZES_ROUTE}/${entry.slug}`)]
}
