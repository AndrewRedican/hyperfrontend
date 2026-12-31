import type { ProductId } from '../products'
import type { Point, View } from './geometry'

/** Prefix of the stage drawing's element ids: one cube per page, so its stylesheet can name them. */
export const STAGE_ID = 'hero-cube'

/** The stage's drawing space. Callouts and the core tile's label are placed as fractions of it. */
export const STAGE_BOX = { width: 1000, height: 820 } as const

/** Where the object stands on the stage and how large it is drawn. */
export const STAGE_VIEW: View = { cx: 540, cy: 410, s: 1.12 }

/**
 * The part of the stage a narrow screen shows: the object alone, cropped
 * around it, with the products listed beneath instead of called out.
 */
export const NARROW_CROP = { x: 200, y: 110, width: 680, height: 560 } as const

/** Width of a callout, in stage units. */
export const CALLOUT_WIDTH = 290

/** Where a product's callout sits and which side of the object it reads from. */
export interface CalloutPlace {
  /** Left edge, in stage units. */
  x: number
  /** Top edge, in stage units. */
  y: number
  /** Which side of the object the callout stands on. */
  side: 'left' | 'right'
}

/** Each product's callout: Workspace above right, Forge below left, Features below right, beside their faces. */
export const CALLOUT_PLACES: Record<ProductId, CalloutPlace> = {
  workspace: { x: 710, y: 60, side: 'right' },
  forge: { x: 0, y: 600, side: 'left' },
  features: { x: 710, y: 600, side: 'right' },
}

/** Height of a callout's title line, where its leader arrives, in stage units. */
const TITLE_MIDDLE = 22

/** Clearance between a leader's end and its callout, in stage units. */
const LEADER_GAP = 12

/**
 * The leader from a product's face to its callout: straight up or down from
 * the face, then across to the callout's title.
 * @param product - Whose callout the leader reaches
 * @param anchor - Where its face is on screen
 * @returns The face anchor, the elbow and the end beside the callout, in stage units
 * @example
 * ```typescript
 * leaderPoints('workspace', [540, 290]) // [[540, 290], [540, 82], [698, 82]]
 * ```
 */
export function leaderPoints(product: ProductId, anchor: Point): Point[] {
  const place = CALLOUT_PLACES[product]
  const y = place.y + TITLE_MIDDLE
  const end = place.side === 'left' ? place.x + CALLOUT_WIDTH + LEADER_GAP : place.x - LEADER_GAP
  const swing = product === 'workspace' ? 0 : place.side === 'left' ? -40 : 40
  return [anchor, [anchor[0] + swing, y], [end, y]]
}

/** A position over the stage, as CSS offsets. */
export interface StagePosition {
  /** Offset from the stage's left edge. */
  left: string
  /** Offset from the stage's top edge. */
  top: string
}

/**
 * A stage position as percentages of the stage, for an element laid over the drawing.
 * @param at - Stage units
 * @returns CSS left and top
 */
export function stagePercent(at: Point): StagePosition {
  return { left: `${(at[0] / STAGE_BOX.width) * 100}%`, top: `${(at[1] / STAGE_BOX.height) * 100}%` }
}
