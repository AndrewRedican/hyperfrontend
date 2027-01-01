import type { CSSProperties } from 'react'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { packageAccentHue } from '@/components/package/package-accents'
import { PackageIcon } from '@/components/package/package-icon'
import { PRODUCTS, productHref } from '@/lib/products'
import { ArrowGlyph } from './discovery-icons'
import { LAUNCH_FILM } from './discovery-model'

/** Where the poster's four buildings meet, as fractions of its width: the composed parts the plates cut along. */
const PLATE_EDGES = [0, 0.37, 0.565, 0.76, 1] as const

/** The play triangle as one open stroke on a 96-unit square, running a little past where it began, the way a brush closes a shape. */
const BRUSH_STROKE = 'M33.2 25.6 74.6 48.2 34 71.4 32.6 21.6'

/** A thinner, broken pass inside the stroke, for the bristles' streaks. */
const BRISTLES = 'M35.2 27.4 72 48.1 35.6 68.8 35 25'

/** A fleck of paint thrown off the brush: x, y, radius and opacity, on the stroke's 96-unit square. */
type Speck = readonly [number, number, number, number]

/**
 * Flecks thrown off the brush across its plate: thickest along the stroke,
 * then thinning, shrinking and fading out toward the plate's edges, with a
 * few stray drops. Placed once from a seeded draw and written down, so every
 * visit and every render paints the same marks. Many fall outside the
 * stroke's square; the plate's own edge is what clips them.
 */
const SPECKS: readonly Speck[] = [
  [42.9, 49.5, 0.56, 0.44],
  [72.9, 55.1, 0.58, 0.79],
  [50.4, 41.1, 0.37, 0.61],
  [72.2, 38.7, 0.56, 0.69],
  [69.0, 30.1, 0.53, 0.48],
  [64.8, 50.6, 0.76, 0.56],
  [31.5, 32.6, 0.4, 0.7],
  [28.9, 47.4, 0.64, 0.59],
  [38.0, 42.8, 0.34, 0.56],
  [50.1, 28.6, 0.6, 0.75],
  [41.6, 58.5, 0.45, 0.56],
  [40.5, 30.8, 0.57, 0.51],
  [38.7, 43.3, 0.63, 0.77],
  [25.3, 54.7, 0.55, 0.62],
  [70.5, 51.9, 0.64, 0.66],
  [28.0, 30.4, 0.51, 0.68],
  [64.3, 58.7, 0.81, 0.71],
  [52.3, 25.0, 0.54, 0.56],
  [28.0, 57.8, 0.52, 0.54],
  [40.5, 43.1, 0.84, 0.67],
  [39.8, 60.3, 0.69, 0.64],
  [52.9, 72.0, 0.3, 0.51],
  [42.9, 45.4, 0.29, 0.59],
  [39.4, 62.7, 0.74, 0.74],
  [72.0, 52.4, 0.5, 0.63],
  [54.0, 39.9, 0.48, 0.36],
  [44.6, 20.5, 0.45, 0.47],
  [71.8, 44.2, 0.55, 0.7],
  [29.6, 60.4, 0.37, 0.66],
  [56.7, 51.1, 0.7, 0.64],
  [61.8, 52.7, 0.29, 0.66],
  [34.0, 32.5, 0.61, 0.63],
  [63.4, 33.2, 0.35, 0.59],
  [41.3, 73.2, 0.48, 0.77],
  [57.3, 45.3, 0.74, 0.57],
  [60.1, 64.3, 0.46, 0.78],
  [49.8, 27.5, 0.6, 0.49],
  [74.0, 52.8, 0.82, 0.57],
  [74.3, 42.7, 0.81, 0.71],
  [51.7, 53.0, 0.53, 0.74],
  [26.5, 31.9, 0.69, 0.69],
  [60.2, 46.6, 0.64, 0.56],
  [28.5, 57.0, 0.37, 0.77],
  [56.8, 50.8, 0.77, 0.7],
  [64.0, 25.1, 1.14, 0.39],
  [60.8, 83.0, 0.55, 0.46],
  [53.6, 113.1, 0.55, 0.36],
  [26.9, 51.1, 0.55, 0.34],
  [-24.0, -39.1, 0.55, 0.36],
  [40.0, -49.2, 0.55, 0.28],
  [56.3, 101.6, 0.61, 0.31],
  [50.6, 118.1, 0.55, 0.31],
  [57.1, 6.3, 0.55, 0.28],
  [15.8, 30.7, 0.64, 0.36],
  [60.8, 13.9, 0.55, 0.34],
  [73.1, -46.0, 0.55, 0.29],
  [46.6, 52.6, 0.74, 0.36],
  [22.4, -56.1, 1.44, 0.37],
  [20.9, 131.1, 0.55, 0.33],
  [79.9, 14.5, 0.68, 0.33],
  [34.1, 5.0, 0.55, 0.29],
  [47.0, 52.3, 0.69, 0.38],
  [60.0, 91.2, 0.61, 0.43],
  [55.0, 166.6, 0.55, 0.28],
  [43.1, 73.9, 0.7, 0.58],
  [49.0, 46.1, 0.55, 0.34],
  [54.2, 54.4, 0.55, 0.37],
  [94.7, 39.5, 0.55, 0.57],
  [46.5, -16.4, 1.01, 0.49],
  [0.9, 66.0, 0.55, 0.28],
  [49.8, 47.8, 0.64, 0.46],
  [44.7, 52.8, 0.59, 0.61],
  [-35.7, 41.3, 1.0, 0.28],
  [51.6, 80.0, 0.55, 0.54],
  [107.5, 143.3, 0.55, 0.28],
  [60.5, 18.0, 0.55, 0.47],
  [16.7, 40.8, 0.68, 0.33],
  [9.8, 37.3, 0.55, 0.57],
  [54.4, 47.2, 0.55, 0.46],
  [66.4, 22.8, 0.55, 0.5],
  [19.2, 41.1, 0.74, 0.44],
  [84.5, 37.3, 0.55, 0.54],
  [33.5, 90.9, 0.66, 0.46],
  [27.2, 58.5, 1.12, 0.42],
  [50.9, 47.0, 0.68, 0.59],
  [40.5, 54.9, 0.72, 0.6],
  [41.7, 83.1, 0.55, 0.58],
  [19.1, -56.7, 0.55, 0.38],
  [29.8, -9.5, 0.65, 0.41],
  [56.3, 25.0, 0.55, 0.57],
  [72.9, -28.0, 0.55, 0.33],
  [46.6, 44.6, 0.55, 0.48],
  [44.3, 105.2, 0.55, 0.5],
  [49.9, 15.2, 0.7, 0.57],
  [91.8, 67.6, 1.33, 0.28],
  [25.6, -65.8, 0.55, 0.28],
  [3.6, 36.9, 0.55, 0.42],
  [95.1, 71.8, 0.55, 0.55],
  [41.8, 155.6, 1.01, 0.28],
  [40.7, 55.9, 0.55, 0.31],
  [47.8, 45.1, 0.55, 0.57],
  [83.0, 60.7, 1.39, 0.6],
  [45.7, 52.2, 0.66, 0.64],
  [78.7, -9.3, 0.55, 0.28],
  [-23.2, 112.3, 0.55, 0.35],
  [46.2, 44.9, 1.07, 0.37],
  [54.8, 121.3, 0.57, 0.41],
  [44.3, 23.1, 0.59, 0.61],
  [14.5, -31.4, 0.55, 0.28],
  [39.2, 99.7, 0.55, 0.34],
  [61.3, 76.8, 0.55, 0.61],
  [63.5, -23.7, 0.55, 0.29],
  [95.7, 100.5, 0.55, 0.34],
  [58.2, -50.2, 0.92, 0.37],
  [101.3, 8.7, 0.55, 0.28],
  [63.7, 60.6, 0.55, 0.42],
  [62.5, -36.4, 0.55, 0.28],
  [49.7, 49.7, 0.6, 0.34],
  [39.9, -39.2, 0.57, 0.45],
  [3.2, 48.9, 0.56, 0.32],
  [57.8, 101.6, 0.59, 0.38],
  [82.9, 69.0, 0.65, 0.52],
  [16.4, 86.5, 0.55, 0.48],
  [50.8, 48.5, 0.66, 0.51],
  [51.6, 44.6, 1.44, 0.52],
  [49.9, 47.3, 1.39, 0.28],
  [50.1, 48.2, 0.55, 0.65],
  [57.8, 75.2, 0.55, 0.57],
  [38.3, 50.8, 0.59, 0.66],
  [17.1, 54.7, 0.55, 0.32],
  [58.2, 90.4, 0.66, 0.54],
  [42.2, 3.0, 0.55, 0.35],
  [51.9, 10.4, 0.55, 0.58],
  [103.8, 30.9, 0.94, 0.51],
  [74.6, 7.1, 0.55, 0.55],
  [54.4, 88.3, 0.55, 0.44],
  [38.6, 60.4, 0.55, 0.6],
  [15.9, 132.8, 0.55, 0.29],
  [47.0, 51.9, 0.57, 0.3],
  [55.7, 14.4, 0.55, 0.51],
  [46.4, -5.8, 0.55, 0.29],
  [50.4, 48.6, 0.68, 0.49],
  [63.4, 78.8, 0.56, 0.33],
  [72.5, 64.3, 1.09, 0.33],
  [-9.6, 43.4, 0.64, 0.33],
  [45.9, -1.9, 0.55, 0.37],
  [49.9, 47.7, 0.55, 0.45],
  [-25.0, -18.4, 0.55, 0.29],
  [35.7, -1.2, 0.64, 0.57],
  [22.3, 24.3, 0.72, 0.37],
  [-7.2, 80.3, 0.55, 0.28],
  [32.5, 92.7, 0.55, 0.51],
  [44.0, 116.8, 1.05, 0.45],
  [47.0, 102.9, 0.55, 0.54],
  [45.1, 14.5, 0.55, 0.55],
  [3.3, -27.8, 0.55, 0.37],
  [98.7, 84.0, 0.55, 0.29],
  [47.7, 45.1, 0.72, 0.4],
  [9.0, 108.4, 0.55, 0.28],
  [49.9, 50.4, 0.55, 0.63],
  [51.8, 74.8, 0.55, 0.65],
  [-3.2, -23.1, 0.55, 0.37],
  [62.7, 68.4, 0.55, 0.45],
  [30.8, -20.6, 0.55, 0.43],
  [67.1, 83.5, 0.55, 0.33],
  [41.7, -24.6, 0.61, 0.47],
  [10.9, 54.4, 0.56, 0.58],
  [89.3, -4.8, 0.55, 0.28],
  [-66.9, 97.8, 0.55, 0.34],
  [-52.7, 23.1, 0.55, 0.28],
  [103.2, 108.7, 0.55, 0.28],
  [81.0, 29.7, 0.55, 0.41],
  [76.0, -6.7, 0.55, 0.42],
  [102.5, 24.4, 0.55, 0.3],
  [10.8, -49.5, 0.55, 0.28],
  [55.4, 24.1, 0.6, 0.43],
  [55.4, 76.9, 0.55, 0.52],
  [11.3, 56.6, 0.55, 0.55],
  [42.8, -15.4, 0.55, 0.3],
  [-50.0, 37.6, 0.55, 0.28],
]

/** The finest spray off the bristles, smaller than any fleck, near the stroke and far from it alike; seeded and written down like the flecks. */
const DUST: readonly Speck[] = [
  [52.3, 72.6, 0.23, 0.41],
  [28.4, 98.2, 0.33, 0.58],
  [81.9, 26.7, 0.32, 0.34],
  [44.9, -65.7, 0.16, 0.37],
  [36.1, 79.4, 0.18, 0.55],
  [55.2, 76.3, 0.31, 0.59],
  [49.1, 47.2, 0.27, 0.52],
  [71.0, 63.3, 0.21, 0.58],
  [26.2, 48.8, 0.19, 0.48],
  [54.9, 82.2, 0.18, 0.37],
  [89.2, 30.7, 0.26, 0.59],
  [88.4, 101.0, 0.17, 0.53],
  [42.1, 41.3, 0.21, 0.33],
  [34.5, -16.8, 0.28, 0.4],
  [31.2, 87.7, 0.27, 0.43],
  [48.7, 46.5, 0.31, 0.42],
  [-20.2, -7.3, 0.29, 0.3],
  [42.4, 92.2, 0.28, 0.59],
  [50.3, 47.7, 0.21, 0.44],
  [46.7, 42.4, 0.22, 0.64],
  [48.2, 71.2, 0.32, 0.53],
  [47.5, 46.4, 0.34, 0.34],
  [44.6, 42.4, 0.18, 0.62],
  [28.6, 35.2, 0.29, 0.46],
  [53.4, 53.9, 0.25, 0.45],
  [43.4, 114.0, 0.31, 0.46],
  [48.1, 48.5, 0.17, 0.41],
  [50.6, 47.1, 0.27, 0.35],
  [71.6, 68.1, 0.28, 0.61],
  [43.6, 48.5, 0.25, 0.62],
  [38.6, 43.1, 0.2, 0.63],
  [99.4, 2.5, 0.2, 0.51],
  [25.1, 78.2, 0.2, 0.62],
  [-55.3, 183.8, 0.25, 0.29],
  [50.1, 48.9, 0.2, 0.5],
  [58.2, 66.5, 0.23, 0.48],
  [25.5, 94.8, 0.2, 0.43],
  [72.2, -6.2, 0.29, 0.4],
  [78.1, 59.7, 0.27, 0.41],
  [45.9, -67.7, 0.22, 0.39],
  [47.3, 55.1, 0.17, 0.44],
  [57.8, 31.8, 0.19, 0.48],
  [76.8, -0.2, 0.34, 0.51],
  [85.9, 94.6, 0.25, 0.29],
  [65.2, 30.2, 0.22, 0.56],
  [70.1, 152.0, 0.16, 0.39],
  [42.1, 21.5, 0.32, 0.41],
  [45.2, 12.8, 0.25, 0.53],
  [53.6, 11.3, 0.25, 0.4],
  [25.4, 5.3, 0.29, 0.53],
  [77.7, 72.4, 0.33, 0.31],
  [14.6, -11.3, 0.32, 0.57],
  [72.5, 75.9, 0.19, 0.46],
  [64.7, 90.1, 0.17, 0.56],
  [47.6, 42.5, 0.3, 0.59],
  [53.0, 53.3, 0.26, 0.47],
  [27.2, 49.2, 0.28, 0.53],
  [14.8, -36.6, 0.34, 0.42],
  [25.5, 102.9, 0.16, 0.46],
  [40.9, 44.5, 0.32, 0.55],
  [44.4, 46.2, 0.33, 0.35],
  [66.5, -6.9, 0.3, 0.3],
  [59.6, -2.3, 0.3, 0.57],
  [55.1, 79.4, 0.33, 0.34],
  [51.4, 46.6, 0.17, 0.57],
  [50.4, 48.7, 0.29, 0.58],
  [37.3, 21.0, 0.28, 0.41],
  [55.3, 100.2, 0.28, 0.46],
  [40.9, 60.1, 0.27, 0.48],
  [64.6, 37.2, 0.3, 0.41],
  [19.6, 21.1, 0.33, 0.52],
  [49.9, 47.9, 0.19, 0.4],
  [49.3, 29.3, 0.28, 0.64],
  [49.3, 39.2, 0.28, 0.48],
  [51.4, 54.0, 0.3, 0.66],
  [42.9, 11.4, 0.27, 0.54],
  [44.5, 23.0, 0.2, 0.44],
  [19.2, 10.4, 0.3, 0.44],
  [87.2, 0.9, 0.19, 0.51],
  [13.8, 17.2, 0.2, 0.62],
  [51.6, 54.1, 0.27, 0.33],
  [13.3, 136.7, 0.32, 0.44],
  [43.1, 17.7, 0.2, 0.63],
  [50.9, 48.1, 0.3, 0.53],
  [51.0, 48.3, 0.26, 0.46],
  [63.9, 27.0, 0.23, 0.51],
  [51.6, 45.6, 0.29, 0.46],
  [48.6, 44.8, 0.19, 0.6],
  [47.6, 49.6, 0.23, 0.34],
  [75.0, 34.3, 0.28, 0.52],
  [50.9, 72.6, 0.23, 0.5],
  [-5.1, -2.8, 0.2, 0.47],
  [48.2, 46.6, 0.33, 0.59],
  [-27.8, 57.4, 0.2, 0.37],
  [18.6, 55.3, 0.27, 0.55],
  [84.3, -7.0, 0.2, 0.33],
  [48.5, 51.5, 0.2, 0.43],
  [43.1, 60.1, 0.32, 0.5],
  [44.7, 39.1, 0.23, 0.59],
  [56.9, 29.2, 0.33, 0.44],
  [37.2, 1.7, 0.23, 0.44],
  [42.2, 57.6, 0.26, 0.36],
  [-4.7, -12.1, 0.34, 0.41],
  [73.3, -80.0, 0.33, 0.27],
  [48.5, 42.8, 0.32, 0.42],
  [103.6, 79.7, 0.21, 0.35],
  [43.0, 6.5, 0.33, 0.6],
  [47.2, 40.8, 0.2, 0.44],
  [1.4, 183.4, 0.3, 0.34],
  [63.4, 48.0, 0.22, 0.52],
  [4.1, 68.1, 0.26, 0.35],
  [49.8, 23.3, 0.3, 0.58],
  [66.8, 30.1, 0.26, 0.49],
  [-8.8, -32.0, 0.25, 0.31],
  [-0.8, 58.6, 0.18, 0.36],
  [58.3, 29.9, 0.19, 0.53],
  [53.4, 80.0, 0.26, 0.46],
  [36.3, 1.1, 0.33, 0.37],
  [16.2, -42.0, 0.27, 0.31],
  [70.0, 62.4, 0.23, 0.35],
]

/** Where the brush lifted off at the corners and dragged a thin tail of paint: x, y, length, width, angle in degrees, opacity. */
const FLICKS: readonly (readonly [number, number, number, number, number, number])[] = [
  [31.9, 17.6, 1.5, 0.45, -8, 0.7],
  [78.3, 49.3, 1.8, 0.42, 26, 0.62],
  [30.9, 75.1, 1.3, 0.4, 158, 0.55],
  [56.5, 63.6, 1.1, 0.32, 150, 0.4],
]

/** The plate the frame's centre falls on, which the play mark is painted onto. */
const MARK_PLATE = PLATE_EDGES.findIndex((edge, index) => edge <= 0.5 && 0.5 < (PLATE_EDGES[index + 1] ?? 1))

/** The product the film's caption names: the one that composes independently deployed parts. */
const FEATURES = PRODUCTS.find((product) => product.id === 'features')

/** Props for {@link FilmPlates}. */
interface FilmPlatesProps {
  /** Opens the player */
  onPlay: () => void
}

/**
 * The launch film under the arc: its poster cut along the stage's four
 * buildings into separately framed plates with the page between them, one
 * picture composed from parts, lit from behind by the film's own colours.
 * The last plate carries the package the film is about, and the way to it
 * sits just beneath.
 * @param props - See {@link FilmPlatesProps}.
 * @param props.onPlay - Opens the player
 * @returns The plates.
 */
export function FilmPlates({ onPlay }: FilmPlatesProps) {
  const style = {
    '--film-hue': packageAccentHue(FEATURES?.packageName ?? ''),
    '--last-plate': 1 - PLATE_EDGES[PLATE_EDGES.length - 2],
  } as CSSProperties
  return (
    <div className="film" style={style}>
      <span aria-hidden="true" className="film__glow" />
      <div className="film__stage">
        <button type="button" onClick={onPlay} aria-label="Play the launch film" data-koi-lit className="film__frame">
          <span className="film__plates">
            {PLATE_EDGES.slice(1).map((end, index) => {
              const start = PLATE_EDGES[index]
              const share = end - start
              return (
                <span
                  key={start}
                  className="film__slice"
                  style={{ flexGrow: share, '--slice-index': index, '--mark-x': `${((0.5 - start) / share) * 100}%` } as CSSProperties}
                >
                  <img
                    src={LAUNCH_FILM.poster}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="film__slice-poster"
                    style={{ width: `${100 / share}%`, left: `${(-start / share) * 100}%` }}
                  />
                  {/* why: painted onto its plate, the mark lifts with that plate and is clipped by its edge */}
                  {index === MARK_PLATE ? (
                    <>
                      <WashMark />
                      <BrushMark />
                    </>
                  ) : null}
                </span>
              )
            })}
          </span>
        </button>
        {/* why: the caption cannot sit inside the button beside a link, so it rides above the last plate in a well clipped to that plate's own outline and lifted with it */}
        {FEATURES ? (
          <span className="film__well">
            <span className="film__plate">
              <PackageIcon packageName={FEATURES.packageName} className="film__plate-mark h-4 w-4" />
              <span>{FEATURES.packageName}</span>
            </span>
          </span>
        ) : null}
      </div>
      {FEATURES ? (
        <div className="film__under">
          <TrackedLink
            href={productHref(FEATURES)}
            event={{ kind: 'product', product: FEATURES.id, destination: FEATURES.page === 'live' ? 'get-started' : 'documentation' }}
            className="film__more"
          >
            Learn more
            <ArrowGlyph className="h-3.5 w-3.5" />
          </TrackedLink>
        </div>
      ) : null}
    </div>
  )
}

/**
 * A dark glaze brushed onto the plate under the play mark: deepest across the
 * mark, holding that depth a while, then falling away quickly toward its rim,
 * with the rough edge and uneven coverage of a wide brush. Its own layer
 * beneath the paint and outside the paint's blend, so it plainly darkens the
 * plate, and it lifts with the plate like the mark does.
 * @returns The glaze
 */
function WashMark() {
  return (
    <span aria-hidden="true" className="film__wash">
      <svg viewBox="0 0 96 96" className="film__brush">
        <defs>
          <radialGradient id="film-brush-wash-fill">
            <stop offset="0" stopColor="rgb(2 6 23)" stopOpacity="0.58" />
            <stop offset="0.4" stopColor="rgb(2 6 23)" stopOpacity="0.54" />
            <stop offset="0.62" stopColor="rgb(2 6 23)" stopOpacity="0.34" />
            <stop offset="0.8" stopColor="rgb(2 6 23)" stopOpacity="0.12" />
            <stop offset="1" stopColor="rgb(2 6 23)" stopOpacity="0" />
          </radialGradient>
          <filter id="film-brush-wash" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="5" result="grain" />
            <feDisplacementMap in="SourceGraphic" in2="grain" scale="10" xChannelSelector="R" yChannelSelector="G" result="rough" />
            <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="3" seed="13" result="blotches" />
            {/* how: broad, soft blotches rather than streaks, so the glaze lies unevenly the way a wide brush leaves it */}
            <feColorMatrix in="blotches" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.6 -0.05" result="load" />
            <feComposite in="rough" in2="load" operator="in" />
          </filter>
        </defs>
        <ellipse cx={52} cy={48} rx={50} ry={56} fill="url(#film-brush-wash-fill)" filter="url(#film-brush-wash)" />
      </svg>
    </span>
  )
}

/**
 * The play mark, painted onto its plate: one brush stroke whose edges a grain
 * roughens and whose paint a streaked noise thins unevenly, the way a loaded
 * brush runs dry along its pull, with flecks and dust thrown across the plate
 * and thin tails where it lifted at the corners. Nothing moves; the
 * stylesheet sets the paint's colour for the theme, and warms it under the
 * pointer.
 * @returns The mark
 */
function BrushMark() {
  return (
    <span aria-hidden="true" className="film__play">
      <svg viewBox="0 0 96 96" className="film__brush">
        <defs>
          <filter id="film-brush-edge" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="grain" />
            <feDisplacementMap in="SourceGraphic" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="film-brush-paint" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="grain" />
            <feDisplacementMap in="SourceGraphic" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" result="rough" />
            <feTurbulence type="fractalNoise" baseFrequency="1.4 0.3" numOctaves="2" seed="11" result="streaks" />
            {/* how: the streaks' alpha, stretched and lowered, becomes the paint's coverage: mostly laid on, thinning in runs, here and there dry */}
            <feColorMatrix in="streaks" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 3.4 -0.42" result="load" />
            <feComposite in="rough" in2="load" operator="in" />
          </filter>
        </defs>
        <path className="film__brush-body" d={BRUSH_STROKE} filter="url(#film-brush-paint)" />
        <g filter="url(#film-brush-edge)">
          <path className="film__brush-bristles" d={BRISTLES} pathLength={1} />
        </g>
        <g className="film__brush-specks">
          {SPECKS.map(([cx, cy, r, opacity]) => (
            <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} opacity={opacity} />
          ))}
          {DUST.map(([cx, cy, r, opacity]) => (
            <circle key={`dust-${cx},${cy}`} cx={cx} cy={cy} r={r} opacity={opacity} />
          ))}
          {FLICKS.map(([cx, cy, rx, ry, angle, opacity]) => (
            <ellipse key={`${cx},${cy}`} cx={cx} cy={cy} rx={rx} ry={ry} opacity={opacity} transform={`rotate(${angle} ${cx} ${cy})`} />
          ))}
        </g>
      </svg>
    </span>
  )
}
