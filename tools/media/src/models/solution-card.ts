import type { Mark } from './banner'

/** How much a box or a wire in a solution card's model stands out. */
export type SolutionTone = 'core' | 'lit' | 'plain' | 'dim'

/** One box in a solution card's model, placed by its centre on the model's own grid. */
export interface SolutionNode {
  /** What links name the box by. */
  id: string
  /** The words in the box. */
  label: string
  /** Horizontal centre, in model units. */
  x: number
  /** Vertical centre, in model units. */
  y: number
  /** Width in model units, when the label needs other than the default. */
  width?: number
  /** Height in model units, when the box holds more than one line. */
  height?: number
  /** How much the box stands out. */
  tone: SolutionTone
  /** A second, smaller line under the label, such as the task a project runs. */
  note?: string
  /** Whether the box wears the solution's mark beside its label. */
  mark?: boolean
  /** Whether a dot on its corner says this is where a change began. */
  flag?: boolean
}

/** A wire between two boxes of the model, drawn beneath them. */
export interface SolutionLink {
  /** Id of one end. */
  from: string
  /** Id of the other end. */
  to: string
  /** How much the wire stands out. */
  tone: SolutionTone
  /** Whether the wire is dashed rather than drawn whole. */
  dashed?: boolean
}

/** A window drawn behind part of the model, such as the host page features are seated in. */
export interface SolutionFrame {
  /** The words in its address bar. */
  label: string
  /** Left edge, in model units. */
  x: number
  /** Top edge, in model units. */
  y: number
  /** Width in model units. */
  width: number
  /** Height in model units. */
  height: number
}

/** The picture of how a solution works that the card draws beside its words. */
export interface SolutionModel {
  /** Width of the model's grid; its height follows from the card. */
  width: number
  /** Height of the model's grid. */
  height: number
  /** A line set over the model, such as the command it shows running. */
  caption?: string
  /** A line set under the model, saying what the picture adds up to. */
  footnote?: string
  /** Windows, drawn first. */
  frames: readonly SolutionFrame[]
  /** Wires, drawn over the windows and under the boxes. */
  links: readonly SolutionLink[]
  /** Boxes, drawn last. */
  nodes: readonly SolutionNode[]
}

/** One face of the brand cube, already projected into the glyph's own coordinates. */
export interface SolutionCubeFace {
  /** Corners, in drawing order. */
  points: readonly (readonly [number, number])[]
  /** Whether this face is the solution's, drawn in its hue rather than plain. */
  lit: boolean
  /** The direction its gradient runs, as SVG's x1, y1, x2 and y2 in the face's own box. */
  vector: readonly [number, number, number, number]
}

/** The brand cube, projected, with the solution's plate lit. */
export interface SolutionCube {
  /** The SVG view box that frames the three visible plates. */
  viewBox: string
  /** The visible plates, in drawing order. */
  faces: readonly SolutionCubeFace[]
}

/** Everything a scene tells the solution card stage. */
export interface SolutionCardConfig {
  /** The name of the site the card links to, set small in the corner. */
  site: string
  /** The site's own mark, drawn beside its name. */
  siteMark: Mark
  /** The solution's hue in degrees, the same one its pages and its face of the cube are tinted with. */
  hue: number
  /** The solution's name. */
  name: string
  /** What kind of thing it is, in a word or two, set after the name. */
  descriptor: string
  /** The claim the card makes, set large: short enough to read at a thumbnail's size. */
  headline: string
  /** The command that installs it, set at the foot of the card. */
  install: string
  /** The solution's mark, worn by the model's central box. */
  mark: Mark
  /** The brand cube with the solution's face lit. */
  cube: SolutionCube
  /** How the solution works, drawn beside the words. */
  model: SolutionModel
}
