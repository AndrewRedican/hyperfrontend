import type { AnvilConfig } from '../models/anvil'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { AnvilFrame } from './render'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { apiChipStyles, renderApiChip, renderForeignLabel } from '../stage/api-chip'
import { defineStage } from '../stage/define-stage'
import { anvilLayout } from './layout'
import { renderAnvil, renderFloor, renderHammer, renderPiece, renderSparks, renderSwing } from './render'
import { anvilTimeline, namesAt, piecesAt } from './timeline'

/**
 * Build the stylesheet for the anvil, with the theme resolved into it.
 *
 * Nothing in HTML carries an `opacity`: a host's name comes and goes by
 * mixing its colour towards nothing, driven by the `--av-on` property its
 * slot sets, so no label is ever composited through a surface of its own.
 *
 * @param config - The pieces as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this stage.
 */
function anvilStyles(config: AnvilConfig, profile: MediaProfile, theme: MediaTheme): string {
  const layout = anvilLayout(config, profile)
  return `
${apiChipStyles(theme, layout.chipPx)}
.av-frame { position: absolute; inset: 0; }
.av-svg { position: absolute; inset: 0; width: ${profile.width}px; height: ${profile.height}px; overflow: visible; }
.av-slot { position: absolute; display: flex; align-items: center; justify-content: center; }
.av-slot .api-foreign { color: color-mix(in srgb, ${theme.text.muted} var(--av-on), transparent); }
`
}

/**
 * Place a chip or a label in a slot of its own, centred on a point.
 *
 * @param markup - The chip or label.
 * @param centreX - Horizontal centre of the slot.
 * @param centreY - Vertical centre of the slot.
 * @param on - How strongly a plain label is drawn, from 0 to 1.
 * @returns HTML for the slot.
 */
function slot(markup: string, centreX: number, centreY: number, on: number): string {
  const width = 200
  const height = 28
  return `<div class="av-slot" style="left: ${(centreX - width / 2).toFixed(1)}px; top: ${(centreY - height / 2).toFixed(1)}px; width: ${width}px; height: ${height}px; --av-on: ${round(on * 100)}%">${markup}</div>`
}

/**
 * Draw the names under the floor: the host a piece comes from, the call that reads it, and the type it leaves as.
 *
 * @param frame - The instant being drawn.
 * @returns HTML for the label and the two chips.
 */
function renderNames(frame: AnvilFrame): string {
  const { config, layout, timeline, atMs } = frame
  const hosts = namesAt(config, timeline, atMs)
    .map((name) => slot(renderForeignLabel(name.host), layout.stationX, layout.captionY, name.on))
    .join('')
  return `${hosts}
    ${slot(renderApiChip(config.reader, config.mark), layout.restX, layout.captionY, 1)}
    ${slot(renderApiChip(config.shape, config.mark), layout.rowX, layout.captionY, 1)}`
}

/**
 * Three unlike pieces made into the same bar on one anvil.
 *
 * The anvil is the package's mark, standing on a floor in the middle of the
 * frame with a hammer raised over it. A piece is thrown in from the left and
 * lands over a host's name, and each piece is cut from a different family of
 * outline: one all diagonals, one all right angles, one all curves. It is
 * thrown up onto the face; the hammer swings back and comes down; the face
 * lights, sparks fly, the anvil is driven down and rings back, and what lies
 * on the face is a bar. The host's name goes at that instant. The bar cools
 * on the face through the colours steel tempers through to the accent, and
 * is thrown to the right, and every bar is the same bar. Once the third has
 * landed the row is complete and the first piece of the next loop is already
 * waiting, which is the frame the loop starts from: the row is thrown out of
 * the frame as that piece goes up.
 */
export const anvilStage: Stage<AnvilConfig> = defineStage<AnvilConfig>({
  id: 'anvil',

  styles: anvilStyles,

  durationMs(config: AnvilConfig): number {
    return anvilTimeline(config).durationMs
  },

  frame({ config, profile, theme, atMs }): string {
    const layout = anvilLayout(config, profile)
    const timeline = anvilTimeline(config)
    const frame: AnvilFrame = { config, layout, timeline, theme, atMs }
    const pieces = piecesAt(config, layout, timeline, atMs)
      .map((piece) => renderPiece(piece, frame))
      .join('')
    return `<div class="av-frame">
      <svg class="av-svg" viewBox="0 0 ${profile.width} ${profile.height}" aria-hidden="true">
        ${renderFloor(frame)}
        ${renderAnvil(frame)}
        ${pieces}
        ${renderSwing(frame)}
        ${renderHammer(frame)}
        ${renderSparks(frame)}
      </svg>
      ${renderNames(frame)}
    </div>`
  },
})
