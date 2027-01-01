import type { NavIconKind } from '../lib/navigation'
import { HuedPackageMark } from './package/hued-package-mark'

/** Paths to the light- and dark-theme asset for a single nav icon kind. */
interface IconSourcePair {
  light: string
  dark: string
}

/** Light/dark asset pair for each nav icon kind that is not a package's own mark, served from `public/nav`. */
const ICON_SOURCES: Record<Exclude<NavIconKind, 'package'>, IconSourcePair> = {
  architecture: { light: '/nav/architecture-light.svg', dark: '/nav/architecture-dark.svg' },
  page: { light: '/nav/page-light.svg', dark: '/nav/page-dark.svg' },
  submodule: { light: '/nav/submodule-light.svg', dark: '/nav/submodule-dark.svg' },
  isomorphic: { light: '/nav/isomorphic-light.svg', dark: '/nav/isomorphic-dark.svg' },
}

/** The generic package box, kept for a package that has no mark drawn yet. */
const GENERIC_PACKAGE: IconSourcePair = { light: '/nav/package-light.svg', dark: '/nav/package-dark.svg' }

/** Props for {@link NavItemIcon}. */
interface NavItemIconProps {
  /** Whether the entry is a published package or product, an architecture document, a page of prose, a nested submodule, or the shared page of an isomorphic entry. */
  kind: NavIconKind
  /** The package whose mark a `package` entry is drawn with */
  packageName?: string
  /** Sizing classes for the icon. Defaults to `h-5 w-5`. */
  className?: string
}

/**
 * Decorative icon shown next to an entry's label in the docs navigation.
 *
 * A package, and a product through its anchor package, is drawn with its own
 * mark in its own hue, the identity it carries on its card and its pages, so a
 * reader learns one picture per package rather than one box for all of them.
 * Every other kind keeps a generic glyph, because what a reader needs from it
 * is the kind: an entry point, an architecture document, a page of prose, or
 * the shared page of an isomorphic entry. Those render both theme variants and
 * swap them with the `.dark` class, so they stay correct without client-side
 * theme detection.
 * @param root0 - The props object.
 * @param root0.kind - What kind of entry the icon marks.
 * @param root0.packageName - The package whose mark a `package` entry is drawn with.
 * @param root0.className - Sizing classes for the icon.
 * @returns The themed nav icon.
 */
export function NavItemIcon({ kind, packageName, className = 'h-5 w-5' }: NavItemIconProps) {
  if (kind === 'package' && packageName) return <HuedPackageMark packageName={packageName} className={`${className} shrink-0`} />
  const src = kind === 'package' ? GENERIC_PACKAGE : ICON_SOURCES[kind]
  const shared = `${className} shrink-0`
  return (
    <>
      <img src={src.light} alt="" aria-hidden="true" className={`${shared} block dark:hidden`} />
      <img src={src.dark} alt="" aria-hidden="true" className={`${shared} hidden dark:block`} />
    </>
  )
}
