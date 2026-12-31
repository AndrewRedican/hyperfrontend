// note: One segment of a surface: a letter or a digit, then up to 63 of letters, digits, `.`, `_` and `-`.
const SEGMENT = /^[a-z0-9][a-z0-9._-]{0,63}$/

/** The longest surface, in characters. */
export const LONGEST_SURFACE = 256

/**
 * Tells whether a text is a path as a surface writes it: the path of a page of the website as its canonical address writes it, lower-case,
 * without its trailing slash, query or fragment, of one to twelve segments.
 *
 * @param text - What may be a surface or a section of the settings.
 * @returns `true` for such a path; `/` alone is none.
 *
 * @example
 * ```typescript
 * isPath('/docs/libraries/server') // => true
 * isPath('/docs/') // => false
 * ```
 */
export function isPath(text: string): boolean {
  const segments = text.split('/')
  return segments[0] === '' && segments.length >= 2 && segments.length <= 13 && segments.slice(1).every((segment) => SEGMENT.test(segment))
}

/**
 * Tells whether a section of the settings holds a surface: the home page holds itself alone, any other section itself and every path below it.
 *
 * @param section - A section of the settings, such as `/docs`.
 * @param surface - The surface, already held to the path grammar.
 * @returns `true` when the section holds it.
 */
function holds(section: string, surface: string): boolean {
  return section === '/' ? surface === '/' : surface === section || surface.startsWith(`${section}/`)
}

/**
 * Tells whether a value names a surface of the website the service takes feedback about: the home page `/`, or a canonical path of at most
 * 256 characters inside one of the sections the settings list. A surface is a page's path and nothing about who visited it, so the same page
 * is the same surface for every visitor and from one release to the next for as long as the page keeps its address.
 *
 * @param value - The value a submission gives.
 * @param sections - The sections the settings list.
 * @returns `true` for a surface the service takes.
 *
 * @example The path of a package's page, and paths that are no surface
 * ```typescript
 * isSurface('/docs/libraries/server', ['/', '/docs']) // => true
 * isSurface('/docs/libraries/server/', ['/', '/docs']) // => false: the trailing slash is not part of a surface
 * isSurface('/admin', ['/', '/docs']) // => false: outside every section
 * ```
 */
export function isSurface(value: unknown, sections: readonly string[]): value is string {
  if (typeof value !== 'string' || value.length > LONGEST_SURFACE) return false
  return (value === '/' || isPath(value)) && sections.some((section) => holds(section, value))
}
