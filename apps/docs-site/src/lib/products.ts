/**
 * The three flagship products, the umbrella they share, and the packages each is associated with.
 *
 * @module lib/products
 */

import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { directoryPage } from './repository'
import { FORGE_REPO_URL, REPO_URL } from './site'

/** Stable identifier of a flagship product, safe to persist in URLs, analytics events and feedback surface ids. */
export type ProductId = 'workspace' | 'forge' | 'features'

/**
 * Whether a product's own introductory page is published yet.
 *
 * `planned` reserves the route without linking to it; `live` means the route
 * file exists. A spec holds this flag to the route files, so it cannot be
 * flipped ahead of the page or left behind it.
 */
export type ProductPageState = 'live' | 'planned'

/** What a piece of evidence lets a reader inspect for themselves. */
export type ProductEvidenceKind = 'repository' | 'live-service' | 'demo' | 'documentation'

/**
 * Something a reader can open to check a product's claim, rather than take it on trust.
 */
export interface ProductEvidence {
  /** What the reader opens, in a few words */
  label: string
  /** Site-relative route or absolute URL */
  href: string
  /** What kind of proof it is */
  kind: ProductEvidenceKind
  /** What it proves, in one sentence */
  proves: string
}

/**
 * One flagship product.
 */
export interface Product {
  /** Stable identifier */
  id: ProductId
  /** Display name, used without the umbrella's name in front of it */
  name: string
  /** npm package a reader installs to start with the product, whose mark and hue the product is drawn with */
  packageName: string
  /** What the product lets a developer do, as one sentence */
  proposition: string
  /** How it does it, in at most two sentences, each checked against the implementation */
  summary: string
  /** The product's own introductory page */
  route: string
  /** Whether {@link Product.route} is published yet */
  page: ProductPageState
  /** The anchor package's documentation */
  docsRoute: string
  /** The anchor package's architecture document */
  architectureRoute: string
  /**
   * Packages a reader meets through this product, anchor first.
   *
   * Association, not dependency: a package is listed when it is part of what
   * the product offers a reader, whether or not the anchor imports it, and a
   * package may belong to more than one product or to none.
   */
  packages: readonly string[]
  /** Proof a reader can open, strongest first */
  evidence: readonly ProductEvidence[]
}

/**
 * The umbrella every product sits under, and the words the site introduces itself with.
 */
export interface Umbrella {
  /** The project's name */
  name: string
  /** Shared proposition, the line a visitor reads first */
  proposition: string
  /** The line beneath the proposition */
  tagline: string
  /** What the project is, in one sentence, for metadata, structured data and machine-readable introductions */
  description: string
  /** Where the focused libraries and utilities are listed, the destination for a reader who wants a part rather than a product */
  librariesRoute: string
}

/** The umbrella the three products share. */
export const UMBRELLA: Umbrella = {
  name: 'HyperFrontend',
  proposition: 'Build on your own terms.',
  tagline:
    'Own how your code is built, where it lives and how your applications come together. Each product stands on its own, and so does every library.',
  description:
    'Open-source TypeScript tooling to build and release a monorepo, host its Git repositories yourself, and compose applications from independently deployed parts, plus the focused libraries they are made from.',
  librariesRoute: '/docs/libraries',
}

/**
 * The flagship products, in the order every surface presents them.
 *
 * The order follows a codebase's life rather than importance: how code is
 * built and released, where it lives and is shared, and what it composes
 * into. None of the three requires another; a reader can adopt any one alone.
 */
export const PRODUCTS: readonly Product[] = [
  {
    id: 'workspace',
    name: 'Workspace',
    packageName: '@hyperfrontend/workspace',
    proposition: 'Organise, build, test, version and release your repository.',
    summary:
      'The hf command runs the tasks of a TypeScript monorepo, runs only what a change affects and says why, and versions and publishes packages from their conventional commits.',
    route: '/products/workspace',
    page: 'planned',
    docsRoute: '/docs/libraries/workspace',
    architectureRoute: '/docs/libraries/workspace/architecture',
    // why: the toolchain behind hf's targets, in the order a change meets them: builder packages, versioning releases, linter and testing check, project-scope reads the project, questions prompts.
    packages: [
      '@hyperfrontend/workspace',
      '@hyperfrontend/builder',
      '@hyperfrontend/versioning',
      '@hyperfrontend/linter',
      '@hyperfrontend/testing',
      '@hyperfrontend/project-scope',
      '@hyperfrontend/questions',
    ],
    evidence: [
      {
        label: 'This repository',
        href: REPO_URL,
        kind: 'repository',
        proves: 'The packages documented here are built, tested, versioned and released with hf.',
      },
      {
        label: 'The pipeline',
        href: '/docs/contributing/pipeline',
        kind: 'documentation',
        proves: 'The repository’s own runs, with the build and coverage state of every project.',
      },
    ],
  },
  {
    id: 'forge',
    name: 'Forge',
    packageName: '@hyperfrontend/forge',
    proposition: 'Host your code where you choose and mirror it where you need it.',
    summary:
      'A Git host you run yourself as one Node.js process on one disk: it decides who may read and push each repository, shows them as web pages, mirrors them to GitHub or any other host, and backs itself up.',
    route: '/products/forge',
    page: 'planned',
    docsRoute: '/docs/libraries/forge',
    architectureRoute: '/docs/libraries/forge/architecture',
    // why: the host's sign-in, storage and request shield are server's modules, so a reader running Forge meets server's documentation; server stays a standalone library too.
    packages: ['@hyperfrontend/forge', '@hyperfrontend/server'],
    evidence: [
      {
        label: 'git.hyperfrontend.dev',
        href: 'https://git.hyperfrontend.dev',
        kind: 'live-service',
        proves: 'A running Forge instance, serving this project.',
      },
      {
        label: 'The mirrored repository',
        href: FORGE_REPO_URL,
        kind: 'repository',
        proves: 'This repository, served by Forge and kept in step with its GitHub copy.',
      },
    ],
  },
  {
    id: 'features',
    name: 'Features',
    packageName: '@hyperfrontend/features',
    proposition: 'Compose applications that develop and deploy independently.',
    summary:
      'A host embeds another team’s app over a typed, supervised channel, whatever framework either is written in, and each app ships as one package the host installs.',
    route: '/products/features',
    page: 'planned',
    docsRoute: '/docs/libraries/features',
    architectureRoute: '/docs/libraries/features/architecture',
    // why: the session protocol and sealed envelope every host-feature channel runs on, the cipher suite under that envelope, and the builder that turns a feature app into its shell package.
    packages: [
      '@hyperfrontend/features',
      '@hyperfrontend/nexus',
      '@hyperfrontend/network-protocol',
      '@hyperfrontend/cryptography',
      '@hyperfrontend/builder',
    ],
    evidence: [
      {
        label: 'Live demos',
        href: '/demos',
        kind: 'demo',
        proves: 'Independently built apps, in different frameworks, running together in one page.',
      },
      {
        label: 'Demo source',
        href: directoryPage('apps/demos'),
        kind: 'repository',
        proves: 'The code of every demo host and feature app.',
      },
    ],
  },
]

/** Lookup backing {@link getProduct}. */
const PRODUCT_BY_ID = createMap(PRODUCTS.map((product): [ProductId, Product] => [product.id, product]))

/**
 * One product by its identifier.
 *
 * @param id - Product identifier
 * @returns The product that identifier names; every {@link ProductId} names one
 *
 * @example
 * ```typescript
 * getProduct('forge').docsRoute // '/docs/libraries/forge'
 * ```
 */
export function getProduct(id: ProductId): Product {
  return PRODUCT_BY_ID.get(id) as Product
}

/**
 * Where a link to a product should go today: its own page once that is
 * published, its package documentation until then.
 *
 * Every surface that links to a product links through this, so publishing a
 * product page is one flag in {@link PRODUCTS} and no surface links to a route
 * that does not exist yet.
 *
 * @param product - The product linked to
 * @returns Site-relative route
 *
 * @example
 * ```typescript
 * productHref(getProduct('workspace')) // '/docs/libraries/workspace' while the page is planned
 * ```
 */
export function productHref(product: Product): string {
  return product.page === 'live' ? product.route : product.docsRoute
}

/**
 * The products a package is associated with, in product order.
 *
 * @param packageName - npm package name
 * @returns Every product listing the package; empty for a focused library or utility no product claims
 *
 * @example
 * ```typescript
 * productsForPackage('@hyperfrontend/builder').map((product) => product.id) // ['workspace', 'features']
 * productsForPackage('@hyperfrontend/list-utils') // []
 * ```
 */
export function productsForPackage(packageName: string): Product[] {
  return PRODUCTS.filter((product) => product.packages.includes(packageName))
}
