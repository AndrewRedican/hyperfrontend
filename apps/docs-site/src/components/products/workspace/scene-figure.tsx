import { findThemedVariants, THEMED_MEDIA_CLASS, THEMED_MEDIA_DARK_CLASS, THEMED_MEDIA_LIGHT_CLASS } from '@/lib/themed-media'

/** Props for {@link SceneFigure}. */
export interface SceneFigureProps {
  /** The recorded scene's directory under `assets/media/` */
  slug: string
  /** What the animation shows, in a sentence, for a reader who cannot see it */
  alt: string
  /** Load it with the page rather than when it nears the viewport; for the figure in the first screen */
  eager?: boolean
  /** Extra classes on the figure */
  className?: string
}

/** One theme's pair: the animation, and the still a reader who asked for less motion is shown instead. */
interface ThemePair {
  /** The animation's URL */
  animation: string
  /** The still's URL */
  still: string
}

/**
 * The still recorded beside an animation, by the recorder's naming: `hero.light.gif` has `poster.light.webp`.
 *
 * @param animation - The animation's site-relative URL
 * @returns The still's site-relative URL
 */
function stillOf(animation: string): string {
  return animation.replace(/\/[a-z]+(\.(?:light|dark))?\.gif$/, '/poster$1.webp')
}

/**
 * A recorded scene in the current theme: the light and dark recordings both
 * in the markup and the theme class showing one, so the server renders a
 * single page. A reader who asked for reduced motion gets the scene's
 * poster still in place of the loop.
 *
 * @param props - See {@link SceneFigureProps}
 * @param props.slug - The scene's directory
 * @param props.alt - What it shows
 * @param props.eager - Whether it loads with the page
 * @param props.className - Extra classes
 * @returns The figure, or nothing when the scene was not recorded in both themes
 */
export function SceneFigure({ slug, alt, eager = false, className = '' }: SceneFigureProps) {
  const variants = findThemedVariants({ slug, file: 'hero.gif' })
  if (variants === null) return null
  const pairs: [string, ThemePair][] = [
    [THEMED_MEDIA_LIGHT_CLASS, { animation: variants.light, still: stillOf(variants.light) }],
    [THEMED_MEDIA_DARK_CLASS, { animation: variants.dark, still: stillOf(variants.dark) }],
  ]

  return (
    <span className={`${THEMED_MEDIA_CLASS} block ${className}`}>
      {pairs.map(([theme, pair]) => (
        <picture key={theme} className={theme}>
          <source media="(prefers-reduced-motion: reduce)" srcSet={pair.still} />
          {/* why: a recorded GIF in both themes; next/image would re-encode it and drop the animation */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={pair.animation}
            alt={theme === THEMED_MEDIA_LIGHT_CLASS ? alt : ''}
            width={variants.width}
            height={variants.height}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            className="block h-auto w-full"
          />
        </picture>
      ))}
    </span>
  )
}
