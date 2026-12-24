import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One icon on a field of 16: what is stroked, what is filled, and its circles as centre and radius. */
interface IconShape {
  /** The stroked path. */
  readonly stroke?: string
  /** The filled path. */
  readonly fill?: string
  /** The stroked circles: x, y and radius. */
  readonly circles?: readonly (readonly [number, number, number])[]
}

// note: Forge's icons, one family: lines of 1.5 on a field of 16, mitred, corners cut at 45 degrees where another family rounds them.
const ICONS = /*#__PURE__*/ freeze({
  directory: { stroke: 'M1.75 3.25h4.5l1.5 1.75h6.5v8.25H1.75z' },
  file: { stroke: 'M3.25 1.75h6l3.5 3.5v9h-9.5z' },
  prose: { stroke: 'M3.25 1.75h6l3.5 3.5v9h-9.5zM5.75 8h4.5M5.75 11h4.5' },
  source: { stroke: 'M3.25 1.75h6l3.5 3.5v9h-9.5zM7 7.75L5.25 9.75 7 11.75M9 7.75l1.75 2-1.75 2' },
  settings: { stroke: 'M3.25 1.75h6l3.5 3.5v9h-9.5zM5.5 8.5h1.5M9 8.5h1.5M5.5 11.25h3.25M10 11.25h.5' },
  link: { stroke: 'M3.25 1.75h6l3.5 3.5v9h-9.5zM6 11.5l3.75-3.75M6.75 7.5H10v3.25' },
  module: { stroke: 'M1.75 3.25h4.5l1.5 1.75h6.5v8.25H1.75zM6.25 7.75h3.5v3h-3.5z' },
  private: { stroke: 'M3.25 7.25h9.5v6.5h-9.5zM5.5 7.25V4.5L7 3h2l1.5 1.5v2.75' },
  public: { stroke: 'M3.25 7.25h9.5v6.5h-9.5zM5.5 7.25V4.5L7 3h2l1.5 1.5V5' },
  trunk: { stroke: 'M8 6.25v5.5M4.25 11.75h7.5M6 14.25h4', circles: [[8, 4, 2.25]] },
  branch: {
    stroke: 'M4.5 5.75v4.5M11.5 6.5V8l-5.25 2.75',
    circles: [
      [4.5, 4, 1.75],
      [4.5, 12, 1.75],
      [11.5, 4.75, 1.75],
    ],
  },
  tag: { stroke: 'M2.25 2.25h5.5l6.25 6.25-5.5 5.5-6.25-6.25z', fill: 'M4.5 4.5h1.75v1.75H4.5z' },
  commit: { stroke: 'M1 8h3.75M11.25 8H15', circles: [[8, 8, 3.25]] },
  mirror: { stroke: 'M8 1.5v13M5 5L2 8l3 3M11 5l3 3-3 3' },
  native: { stroke: 'M1.75 4.25h10c0 1.5 1 2.5 2.5 2.5-1 1.75-3 2.5-5 2.5v2.25h2.5v2.25h-8.5V11.5h2.5V9.25c-2.25 0-4-2-4-5z' },
  warn: { stroke: 'M8 2l6.25 11.5H1.75zM8 6.5v3.25M8 11.25v.75' },
  copy: { stroke: 'M5.75 5.75h8v8h-8zM10.25 5.5V2.25h-8v8H5.5' },
  download: { stroke: 'M8 1.75v8.5M4.25 7L8 10.75 11.75 7M2.25 13.75h11.5' },
  chevron: { stroke: 'M6 3l5 5-5 5' },
  sun: {
    stroke: 'M8 1v1.75M8 13.25V15M1 8h1.75M13.25 8H15M3 3l1.25 1.25M11.75 11.75L13 13M3 13l1.25-1.25M11.75 4.25L13 3',
    circles: [[8, 8, 2.75]],
  },
  moon: { stroke: 'M13.5 9.75A6 6 0 0 1 6.25 2.5a6 6 0 1 0 7.25 7.25z' },
  auto: { fill: 'M8 2.5a5.5 5.5 0 0 1 0 11z', circles: [[8, 8, 6.25]] },
  read: { stroke: 'M8 4.25L1.75 2.75v9.5L8 13.75l6.25-1.5v-9.5zM8 4.25v9.5' },
  inspect: { stroke: 'M3 1.75v10.5h4M3 5h4M8.75 3.25h5v3.5h-5zM8.75 10.5h5V14h-5z' },
  trace: {
    stroke: 'M8 4h6.25M8 8h4M8 12h5.5M3.75 5.75v.5M3.75 9.75v.5',
    circles: [
      [3.75, 4, 1.75],
      [3.75, 8, 1.75],
      [3.75, 12, 1.75],
    ],
  },
  person: { stroke: 'M2.5 14.25c.5-3 2.5-4.75 5.5-4.75s5 1.75 5.5 4.75', circles: [[8, 5, 2.75]] },
  peek: { stroke: 'M1.25 8L5 4h6l3.75 4L11 12H5z', circles: [[8, 8, 1.75]] },
  out: { stroke: 'M9.5 2.75H2.75v10.5H9.5M6.5 8h7.75M11.5 5l3 3-3 3' },
  mark: { stroke: 'M4.75 1.75h6.5l3 3v6.5l-3 3h-6.5l-3-3v-6.5z', fill: 'M6.5 6.5h3v3h-3z' },
} as const satisfies Readonly<Record<string, IconShape>>)

/** The name of one of Forge's icons. */
export type IconName = keyof typeof ICONS

/**
 * Writes the shapes of an icon, without the element around them.
 *
 * @param name - Which drawing of the family.
 * @returns The paths and circles.
 */
function shapesOf(name: IconName): string {
  const shape: IconShape = ICONS[name]
  return [
    shape.stroke === undefined ? '' : `<path d="${shape.stroke}"/>`,
    ...(shape.circles ?? []).map(([x, y, radius]) => `<circle cx="${x}" cy="${y}" r="${radius}"/>`),
    shape.fill === undefined ? '' : `<path d="${shape.fill}" fill="currentColor" stroke="none"/>`,
  ].join('')
}

/**
 * Every icon once, as symbols a page holds out of sight: each icon on the page is then a reference to its symbol, so a listing of
 * thousands of rows carries each drawing once.
 */
export const ICON_SPRITE = `<svg class="sprite" aria-hidden="true">${/*#__PURE__*/ (keys(ICONS) as IconName[]).map((name) => `<symbol id="i-${name}" viewBox="0 0 16 16">${shapesOf(name)}</symbol>`).join('')}</svg>`

/**
 * Writes one of Forge's icons as a reference to its symbol in the page, drawn in the colour of the text around it. It is decoration:
 * what it stands beside says what it means, so a reader of the page aloud is not told of it.
 *
 * @param name - Which drawing of the family.
 * @returns The element, of the class `i`.
 *
 * @example Beside a directory's name
 * ```typescript
 * `${icon('directory')} src`
 * // => '<svg class="i" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><use href="#i-directory"/></svg> src'
 * ```
 */
export function icon(name: IconName): string {
  return `<svg class="i" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><use href="#i-${name}"/></svg>`
}

/**
 * Writes one of Forge's icons as a document of its own, in a mid grey that reads on a light and on a dark tab.
 *
 * @param name - Which drawing of the family.
 * @returns The SVG document.
 *
 * @example The icon of an instance that gave none
 * ```typescript
 * iconDocument('mark')
 * ```
 */
export function iconDocument(name: IconName): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#7d7d7d" stroke-width="1.5" color="#7d7d7d">${shapesOf(name)}</svg>`
}
