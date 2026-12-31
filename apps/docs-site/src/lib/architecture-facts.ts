/**
 * Facts the architecture page draws that come from the packages themselves rather than from the document.
 *
 * @module lib/architecture-facts
 */

import type { Product } from './products'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { LIBRARIES } from './content'
import { PRODUCTS } from './products'

const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/** One product's package importing another product's package. */
export interface CrossImport {
  /** The product whose package imports */
  from: Product
  /** The product whose package is imported */
  to: Product
}

/** A package shared by more than one product. */
export interface SharedPackage {
  /** npm package name */
  name: string
  /** Every product it belongs to, in product order */
  products: Product[]
}

/** The parts of a package manifest that name what it imports. */
interface Manifest {
  /** Packages it needs at runtime */
  dependencies?: Record<string, string>
  /** Packages it expects its consumer to provide */
  peerDependencies?: Record<string, string>
}

/**
 * The packages a package's manifest says it needs at runtime.
 *
 * @param packageName - npm package name of a documented library
 * @returns Its dependency and peer dependency names, or none when the site does not document it
 */
function runtimeImports(packageName: string): string[] {
  const library = LIBRARIES.find((entry) => entry.packageName === packageName)
  if (!library) return []
  const manifest = parse(readFileSync(join(WORKSPACE_ROOT, dirname(library.readmePath), 'package.json'), 'utf-8')) as Manifest
  return [...keys(manifest.dependencies ?? {}), ...keys(manifest.peerDependencies ?? {})]
}

/**
 * Every case of one product's own package importing another product's own
 * package, read from the manifests. These are the cases that show belonging
 * and importing are separate: the import is real, and the imported package
 * still belongs to its own product.
 *
 * @param products - The products to look across
 * @returns The imports, in product order of the importer
 */
export function crossProductImports(products: readonly Product[] = PRODUCTS): CrossImport[] {
  return products.flatMap((from) =>
    products.filter((to) => to !== from && runtimeImports(from.packageName).includes(to.packageName)).map((to) => ({ from, to }))
  )
}

/**
 * The packages that belong to more than one product.
 *
 * @param products - The products to look across
 * @returns Each shared package with its products, in the order the first product lists them
 */
export function sharedPackages(products: readonly Product[] = PRODUCTS): SharedPackage[] {
  const names = products.flatMap((product) => product.packages).filter((name, index, all) => all.indexOf(name) === index)
  return names
    .map((name) => ({ name, products: products.filter((product) => product.packages.includes(name)) }))
    .filter((entry) => entry.products.length > 1)
}
