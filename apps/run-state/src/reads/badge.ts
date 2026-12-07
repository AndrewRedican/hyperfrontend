import type { ProjectStatus } from '@hyperfrontend/forge/runs'

/** What one status is drawn as. */
interface Drawn {
  /** The words on the right part. */
  readonly words: string
  /** The ground of the right part. */
  readonly ground: string
  /** The width of the right part, in units. */
  readonly width: number
}

// note: The right part of each status: its words, its ground, and a width that holds the words at 11 units.
const PARTS: Readonly<Record<ProjectStatus['status'], Drawn>> = {
  passing: { words: 'passing', ground: '#3c1', width: 52 },
  failing: { words: 'failing', ground: '#e05d44', width: 46 },
  unknown: { words: 'no status', ground: '#9f9f9f', width: 60 },
}

// note: The width of the left part, which holds the word build.
const LEFT = 37

/**
 * Draws a project's badge: an image 20 units high in two flat parts, the word `build` on dark grey and then the status on its own ground,
 * `passing` on green, `failing` on red, and `no status` on mid grey where nothing is known. The text is white, 11 units, and the image
 * carries both words as its title and its label. Nothing of a request is written into it: the project's name is not in the image.
 *
 * @param status - The project's status.
 * @returns The image, as SVG text.
 *
 * @example The image of a project nothing ran
 * ```typescript
 * badge('unknown').includes('<title>build: no status</title>') // => true
 * ```
 */
export function badge(status: ProjectStatus['status']): string {
  const { words, ground, width } = PARTS[status]
  const label = `build: ${words}`
  const text = 'fill="#fff" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"'
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LEFT + width}" height="20" role="img" aria-label="${label}">`,
    `<title>${label}</title>`,
    `<rect width="${LEFT}" height="20" fill="#555"/>`,
    `<rect x="${LEFT}" width="${width}" height="20" fill="${ground}"/>`,
    `<text x="${LEFT / 2}" y="14" ${text}>build</text>`,
    `<text x="${LEFT + width / 2}" y="14" ${text}>${words}</text>`,
    '</svg>',
  ].join('')
}
