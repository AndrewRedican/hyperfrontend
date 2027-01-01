import type { Mark } from './banner'
import type { SolutionCube } from './solution-card'

/** One visible plate of the brand cube, projected, with the solution it belongs to. */
export interface SiteCubeFace {
  /** The plate's corners on screen, in the cube's view box. */
  points: readonly (readonly [number, number])[]
  /** The solution whose plate it is, as the cube model names it, or null for a plate no solution holds. */
  solution: string | null
  /** The direction its gradient runs in, as x1, y1, x2 and y2 of an SVG linear gradient. */
  vector: readonly [number, number, number, number]
}

/** The brand cube in its published pose, every visible plate named for its solution. */
export interface SiteCube {
  /** The view box that holds the three visible plates with room for their outline. */
  viewBox: string
  /** The visible plates. */
  faces: readonly SiteCubeFace[]
}

/** One solution as the site card lists it. */
export interface SiteSolution {
  /** Its id, which names its plate of the cube. */
  id: string
  /** Its display name. */
  name: string
  /** What kind of thing it is, in a word or two. */
  descriptor: string
  /** The hue its pages and its plate of the cube are tinted with, in degrees. */
  hue: number
  /** The brand cube with its plate lit, drawn small beside its name. */
  cube: SolutionCube
}

/** What the site card is drawn from. */
export interface SiteCardConfig {
  /** The site's name, set small in the corner. */
  site: string
  /** The site's own mark, drawn beside its name. */
  siteMark: Mark
  /** The site's claim, set large: the proposition its home page opens with. */
  headline: string
  /** The line under the claim: what the project is, in a few words. */
  lead: string
  /** The solutions, in the order every surface presents them. */
  solutions: readonly SiteSolution[]
  /** The brand cube, drawn large with every solution's plate in its hue. */
  cube: SiteCube
}
