import type { ProductId } from '@/lib/products'
import { packageAccentHue } from '@/components/package/package-accents'
import { PRODUCTS } from '@/lib/products'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Each product's hue, taken from its anchor package's accent, which is the
 * colour its face of the cube wears wherever the landing page draws it.
 * @returns Hue in degrees, by product
 * @example
 * ```typescript
 * productHues() // { workspace: 104, forge: 28, features: 217 }
 * ```
 */
export function productHues(): Record<ProductId, number> {
  return fromEntries(PRODUCTS.map((product) => [product.id, packageAccentHue(product.packageName)])) as Record<ProductId, number>
}
