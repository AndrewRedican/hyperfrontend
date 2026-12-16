import type { MirrorConfig } from '../models/mirror'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { MirrorFrame } from './render'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { apiChipStyles, renderApiChip, renderForeignLabel } from '../stage/api-chip'
import { defineStage } from '../stage/define-stage'
import { mirrorLayout } from './layout'
import { renderGround, renderHosts, renderMachine, renderTravellers, renderWires } from './render'
import { mirrorTimeline, presenceAt } from './timeline'

/**
 * Build the stylesheet for the stage, with the theme resolved into it.
 *
 * @param _config - The scene's configuration, which changes no style.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this stage.
 */
function mirrorStyles(_config: MirrorConfig, profile: MediaProfile, theme: MediaTheme): string {
  return `
${apiChipStyles(theme, mirrorLayout(profile).chipPx)}
.mr-frame { position: absolute; inset: 0; }
.mr-svg { position: absolute; inset: 0; width: ${profile.width}px; height: ${profile.height}px; overflow: visible; }
.mr-name { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; }
.mr-name .api-foreign { color: color-mix(in srgb, ${theme.text.muted} var(--mr-on), ${theme.text.faint}); }
`
}

/**
 * One history kept at home, and the copy of it another host holds.
 *
 * A machine stands on the left, the home in the middle with the repository's
 * commits inside it, and on the right, smaller and plain, the host that holds
 * a copy. A commit travels from the machine into the home, the history moves
 * down a row to take it, and a copy of it goes on to the right. Then the host
 * on the right goes dark: its panel empties to a dashed outline and the wire
 * to it ends halfway. The next commits land in the home as before, and their
 * copies wait at the end of the wire. When the host is back they go across one
 * after the other and the two histories are the same again, which is the frame
 * the loop starts from.
 */
export const mirrorStage: Stage<MirrorConfig> = defineStage<MirrorConfig>({
  id: 'mirror',

  styles: mirrorStyles,

  durationMs(config: MirrorConfig): number {
    return mirrorTimeline(config).durationMs
  },

  frame({ config, profile, theme, atMs }): string {
    const layout = mirrorLayout(profile)
    const frame: MirrorFrame = { config, layout, timeline: mirrorTimeline(config), theme, atMs }
    const name = (markup: string, x: number, on = 1): string =>
      `<div class="mr-name" style="left: ${x.toFixed(1)}px; top: ${layout.captionY.toFixed(1)}px; --mr-on: ${round(on * 100)}%">${markup}</div>`
    const { home, machine, mirror } = layout
    return `<div class="mr-frame">
      <svg class="mr-svg" viewBox="0 0 ${profile.width} ${profile.height}" aria-hidden="true">
        ${renderGround(frame)}
        ${renderWires(frame)}
        ${renderHosts(frame)}
        ${renderTravellers(frame)}
        ${renderMachine(frame)}
      </svg>
      ${name(renderForeignLabel(config.source), machine.x + machine.w / 2)}
      ${name(renderApiChip(config.home, config.mark), home.panel.x + home.panel.w / 2)}
      ${name(renderForeignLabel(config.mirror), mirror.panel.x + mirror.panel.w / 2, presenceAt(config, atMs))}
    </div>`
  },
})
