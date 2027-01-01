import type { ForgeGlyph } from './forge-content'

/** Each glyph's strokes, on a 24 by 24 grid. */
const PATHS: Readonly<Record<ForgeGlyph, string>> = {
  terminal: 'M4 5h16v12H4zM7.5 9.5l2.5 2-2.5 2M12 14h4M8 20h8',
  page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 11h6M9 14h6M9 17h4',
  key: 'M14.5 4a5.5 5.5 0 1 1-3.9 9.4L5 19v2H3v-3l5.6-5.6A5.5 5.5 0 0 1 14.5 4zM16 8.5h.01',
  mirror: 'M4 7h12M13 4l3 3-3 3M20 17H8M11 14l-3 3 3 3',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  signal:
    'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8',
}

/** Props for {@link ForgeGlyphIcon}. */
export interface ForgeGlyphIconProps {
  /** Which glyph */
  glyph: ForgeGlyph
  /** Sizing classes */
  className?: string
}

/**
 * A line glyph for one of Forge's duties, drawn in the current colour. It is
 * decorative: the duty is always named in text beside it.
 *
 * @param props - See {@link ForgeGlyphIconProps}
 * @param props.glyph - Which glyph
 * @param props.className - Sizing classes
 * @returns The drawing
 */
export function ForgeGlyphIcon({ glyph, className = 'h-5 w-5' }: ForgeGlyphIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[glyph]} />
    </svg>
  )
}
