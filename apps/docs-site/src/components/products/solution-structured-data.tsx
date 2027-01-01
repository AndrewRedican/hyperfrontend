import type { Product } from '@/lib/products'
import { JsonLd } from '@/components/json-ld'
import { getPackageFacts } from '@/lib/package-facts'
import { directoryPage, filePage } from '@/lib/repository'
import { SITE_URL } from '@/lib/site'

/** The scope every package name carries, which its directory under `libs/` is named without. */
const SCOPE = '@hyperfrontend/'

/**
 * The structured data a solution page states: the source code it introduces.
 *
 * `SoftwareSourceCode` describes what the page is about exactly: an
 * open-source TypeScript package with a public repository and a licence. It
 * names no price, rating or offer, because none exists to state.
 * @param product - The solution the page introduces
 * @returns The schema.org object
 */
export function solutionStructuredData(product: Product): Record<string, unknown> {
  const license = getPackageFacts(product.packageName)?.license ?? ''
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareSourceCode',
    name: product.packageName,
    alternateName: product.name,
    description: `${product.proposition} ${product.summary}`,
    url: `${SITE_URL}${product.route}/`,
    codeRepository: directoryPage(`libs/${product.packageName.slice(SCOPE.length)}`),
    programmingLanguage: 'TypeScript',
    ...(license === '' ? {} : { license: filePage('LICENSE.md') }),
  }
}

/** Props for {@link SolutionStructuredData}. */
export interface SolutionStructuredDataProps {
  /** The solution the page introduces */
  product: Product
}

/**
 * The solution page's structured data, as a JSON-LD script.
 * @param props - See {@link SolutionStructuredDataProps}
 * @param props.product - The solution the page introduces
 * @returns The script tag
 */
export function SolutionStructuredData({ product }: SolutionStructuredDataProps) {
  return <JsonLd data={solutionStructuredData(product)} />
}
