import type { ProductId } from '../products'
import type { FaceId, Rotation } from './geometry'
import { abs } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { PRODUCT_FACE } from './geometry'

/** Values that ease toward whatever the reader is pointing at. */
export interface Motion {
  /** Turn added to the construction's own. */
  rotation: Rotation
  /** How far each product's plate has stepped out toward the viewer. */
  lift: Record<ProductId, number>
  /** How strongly each product's plate wears its own hue. */
  tint: Record<ProductId, number>
  /** How far each product's plate has receded behind the one in focus. */
  dim: Record<ProductId, number>
  /** How brightly the core tile is lit. */
  glow: number
}

/** What the reader is doing: the values {@link Motion} eases toward. */
export interface MotionInput {
  /** The product hovered or focused, if any. */
  focus: ProductId | null
  /** A turn the reader is dragging the object through, if any. */
  drag: Rotation | null
  /** Whether the core tile is hovered, focused or tapped. */
  core: boolean
}

/** How far a plate steps out when its product is in focus, in world units. */
export const FOCUS_LIFT = 48

const PRODUCT_IDS: readonly ProductId[] = ['workspace', 'forge', 'features']

/** At rest: nothing in focus, nothing lit. */
export const MOTION_AT_REST: Motion = {
  rotation: { yaw: 0, tilt: 0 },
  lift: { workspace: 0, forge: 0, features: 0 },
  tint: { workspace: 0, forge: 0, features: 0 },
  dim: { workspace: 0, forge: 0, features: 0 },
  glow: 0,
}

/**
 * Per-product values from a rule.
 * @param value - The value for one product
 * @returns A value for every product
 */
function perProduct(value: (product: ProductId) => number): Record<ProductId, number> {
  return { workspace: value('workspace'), forge: value('forge'), features: value('features') }
}

/**
 * The turn that presents a product's plate: the side plates swing toward the
 * viewer and the top plate tips forward.
 * @param focus - The product in focus
 * @returns Yaw and tilt that present its plate
 */
function presentingTurn(focus: ProductId | null): Rotation {
  const face = focus === null ? null : PRODUCT_FACE[focus]
  return { yaw: face === 'left' ? 0.2 : face === 'right' ? -0.2 : 0, tilt: face === 'top' ? 0.16 : 0 }
}

/**
 * Where the motion settles for an input.
 * @param input - What the reader is doing
 * @returns The motion it eases toward
 */
export function motionTarget(input: MotionInput): Motion {
  const { focus } = input
  return {
    rotation: input.drag ?? presentingTurn(focus),
    lift: perProduct((product) => (product === focus ? FOCUS_LIFT : 0)),
    tint: perProduct((product) => (product === focus ? 1 : 0)),
    dim: perProduct((product) => (focus !== null && product !== focus ? 1 : 0)),
    glow: input.core ? 1 : 0,
  }
}

/**
 * One frame of easing toward a target.
 * @param from - The current motion
 * @param to - The target
 * @param k - Fraction of the remaining distance covered this frame; 1 arrives at once
 * @returns The next motion
 */
export function stepMotion(from: Motion, to: Motion, k: number): Motion {
  const toward = (a: number, b: number): number => a + (b - a) * k
  const each = (a: Record<ProductId, number>, b: Record<ProductId, number>) => perProduct((product) => toward(a[product], b[product]))
  return {
    rotation: { yaw: toward(from.rotation.yaw, to.rotation.yaw), tilt: toward(from.rotation.tilt, to.rotation.tilt) },
    lift: each(from.lift, to.lift),
    tint: each(from.tint, to.tint),
    dim: each(from.dim, to.dim),
    glow: toward(from.glow, to.glow),
  }
}

/**
 * Whether the motion is close enough to its target to stop animating.
 * @param from - The current motion
 * @param to - The target
 * @returns True once every value is within a thousandth of its target, a hundredth of a unit for lifts
 */
export function motionSettled(from: Motion, to: Motion): boolean {
  const near = (a: number, b: number, within = 1e-3): boolean => abs(a - b) < within
  return (
    near(from.rotation.yaw, to.rotation.yaw) &&
    near(from.rotation.tilt, to.rotation.tilt) &&
    near(from.glow, to.glow) &&
    PRODUCT_IDS.every(
      (product) =>
        near(from.lift[product], to.lift[product], 1e-2) &&
        near(from.tint[product], to.tint[product]) &&
        near(from.dim[product], to.dim[product])
    )
  )
}

/**
 * The lift each plate carries, keyed by plate rather than product.
 * @param motion - The current motion
 * @returns Lift per plate
 */
export function plateLift(motion: Motion): Partial<Record<FaceId, number>> {
  return {
    [PRODUCT_FACE.workspace]: motion.lift.workspace,
    [PRODUCT_FACE.forge]: motion.lift.forge,
    [PRODUCT_FACE.features]: motion.lift.features,
  }
}
