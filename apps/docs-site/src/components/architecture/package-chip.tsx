import type { MapPackage } from '@/lib/architecture-page'
import type { Product } from '@/lib/products'
import { packageAccentHue } from '@/components/package/package-accents'
import { PackageIcon } from '@/components/package/package-icon'
import { canonicalHref } from '@/lib/canonical-href'

/** The scope every package name opens with, drawn quieter than the name after it. */
const SCOPE = '@hyperfrontend/'

/** Props for {@link PackageChip}. */
export interface PackageChipProps {
  /** The package, and the overview it links to */
  entry: MapPackage
  /** The product it is shown under, when the chip is the product's own package */
  anchorOf?: Product
  /** Other products the package also belongs to */
  alsoIn?: readonly Product[]
}

/**
 * One package as a link to its overview: its mark in its own hue, then its
 * name with the shared scope drawn quieter, so a row of them reads by the part
 * that differs. The product's own package is filled in the product's hue. A
 * package that belongs to more than one product carries a dot in each other
 * product's hue, and says so in words for a reader who cannot see the dots.
 *
 * @param props - See {@link PackageChipProps}
 * @param props.entry - The package and its overview
 * @param props.anchorOf - The product whose own package this is
 * @param props.alsoIn - Other products the package belongs to
 * @returns The chip
 */
export function PackageChip({ entry, anchorOf, alsoIn = [] }: PackageChipProps) {
  const short = entry.name.startsWith(SCOPE) ? entry.name.slice(SCOPE.length) : entry.name
  const tone = anchorOf
    ? {
        borderColor: `color-mix(in srgb, var(--cube-${anchorOf.id}-ink) 45%, transparent)`,
        backgroundColor: `color-mix(in srgb, var(--cube-${anchorOf.id}-ink) 12%, transparent)`,
      }
    : undefined

  return (
    <a
      href={canonicalHref(entry.href)}
      className="eco-chip group inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 py-1 pl-1.5 pr-2.5 font-mono text-xs text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
      style={tone}
    >
      <span className="grid h-4 w-4 place-items-center" style={{ color: `hsl(${packageAccentHue(entry.name)} 60% 50%)` }}>
        <PackageIcon packageName={entry.name} className="h-4 w-4" />
      </span>
      <span>
        <span className="text-slate-400 dark:text-slate-500">{SCOPE}</span>
        <span className="font-semibold">{short}</span>
      </span>
      {alsoIn.map((product) => (
        <span
          key={product.id}
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: `var(--cube-${product.id}-ink)` }}
          title={`Also part of ${product.name}`}
        >
          <span className="sr-only">, also part of {product.name}</span>
        </span>
      ))}
    </a>
  )
}
