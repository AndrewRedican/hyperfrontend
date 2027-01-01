/**
 * The shape every pill in a guide's metadata row shares: its type, how it
 * was verified, its complexity and the packages it involves. Sharing one
 * height, padding, radius and icon size lets a mixed row read as one row
 * and wrap as whole pills. Only colour and typeface tell the pills apart:
 * a package is set in mono with its own mark, and a label is set in the
 * body face. The package pill is a link that narrows the list, so its
 * height is the one the others take.
 */
export const PILL_SHAPE_CLASS = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs'

/** The size of a mark or glyph leading a pill's label, so a package mark and a check sit on the same line. */
export const PILL_ICON_CLASS = 'h-3.5 w-3.5 shrink-0'
