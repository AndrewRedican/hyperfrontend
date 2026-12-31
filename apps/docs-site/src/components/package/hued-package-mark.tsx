import type { CSSProperties } from 'react'
import { packageAccentHue } from './package-accents'
import { PackageIcon } from './package-icon'

/** Props for {@link HuedPackageMark}. */
export interface HuedPackageMarkProps {
  /** npm package name the mark belongs to */
  packageName: string
  /** Sizing classes; the mark fills whatever box these give it */
  className?: string
  /** What a screen reader should call the mark; omitted, it is decorative */
  label?: string
}

/**
 * A package's mark in the package's own hue, at the lightness each theme reads
 * it at: deeper on a light ground and lighter on a dark one, the pair the
 * search results draw their marks in. It is the small form of a package's
 * identity, for lists where the package is already named beside it.
 * @param props - See {@link HuedPackageMarkProps}.
 * @param props.packageName - npm package name the mark belongs to
 * @param props.className - Sizing classes
 * @param props.label - What a screen reader should call the mark
 * @returns The tinted mark.
 * @example
 * ```tsx
 * <HuedPackageMark packageName="@hyperfrontend/forge" className="h-4 w-4" />
 * ```
 */
export function HuedPackageMark({ packageName, className = 'h-4 w-4', label }: HuedPackageMarkProps) {
  return (
    <span
      className={`inline-grid place-items-center text-[hsl(var(--mark-hue)_62%_44%)] dark:text-[hsl(var(--mark-hue)_72%_66%)] ${className}`}
      style={{ '--mark-hue': packageAccentHue(packageName) } as CSSProperties}
    >
      <PackageIcon packageName={packageName} className="h-full w-full" label={label} />
    </span>
  )
}
