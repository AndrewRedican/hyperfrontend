import type { MediaProfile } from '../models/profile'
import type { SolutionCardConfig } from '../models/solution-card'
import { describe, expect, it } from '@hyperfrontend/testing'
import { resolveTheme } from '../theme/resolve'
import { solutionCardStage } from './stage'

const profile: MediaProfile = { id: 'card', intent: 'tests', width: 1200, height: 630, scale: 1, fps: 4 }

const theme = resolveTheme('dark', 28, undefined)

/**
 * A card with the smallest model that still has a wire, and the headline given.
 *
 * @param headline - The claim the card makes.
 * @returns The configuration.
 */
function card(headline: string): SolutionCardConfig {
  return {
    site: 'hyperfrontend',
    siteMark: [],
    hue: 28,
    name: 'Forge',
    descriptor: 'Git hosting',
    headline,
    install: 'npm install @hyperfrontend/forge',
    mark: [],
    cube: {
      viewBox: '0 0 10 10',
      faces: [
        {
          points: [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
          lit: true,
          vector: [0, 1, 1, 0],
        },
        {
          points: [
            [0, 0],
            [0, 1],
            [1, 1],
          ],
          lit: false,
          vector: [0, 0, 1, 1],
        },
      ],
    },
    model: {
      width: 480,
      height: 440,
      frames: [],
      links: [{ from: 'a', to: 'b', tone: 'lit', dashed: true }],
      nodes: [
        { id: 'a', label: 'git <clients>', x: 60, y: 60, tone: 'plain' },
        { id: 'b', label: 'forge serve', x: 240, y: 220, tone: 'core', mark: true },
      ],
    },
  }
}

/**
 * The headline's font size a stylesheet sets.
 *
 * @param css - The stylesheet.
 * @returns The size in pixels.
 */
function headlineSize(css: string): number {
  const match = /\.sc-headline \{[^}]*font-size: (\d+)px/.exec(css)
  return match === null ? Number.NaN : Number(match[1])
}

describe('the solution card stage', () => {
  it('sets every word the scene gives it, escaped', () => {
    const markup = solutionCardStage.frame({ config: card('Host your Git yourself.'), profile, theme, atMs: 0 })
    expect(
      ['Host your Git yourself.', 'Forge', 'Git hosting', 'npm install @hyperfrontend/forge', 'git &lt;clients&gt;'].every((text) =>
        markup.includes(text)
      )
    ).toBe(true)
  })

  it('lights only the solution’s face of the cube', () => {
    const markup = solutionCardStage.frame({ config: card('x'), profile, theme, atMs: 0 })
    expect(markup.match(/fill="url\(#sc-face\)"/g)?.length).toBe(1)
  })

  it('draws a wire for each link between two boxes it has', () => {
    const markup = solutionCardStage.frame({ config: card('x'), profile, theme, atMs: 0 })
    expect(markup.match(/<line x1="60" y1="60" x2="240" y2="220"/g)?.length).toBe(1)
  })

  it('sets a short headline at full size and steps a long one down', () => {
    const short = headlineSize(solutionCardStage.styles(card('Compose apps.'), profile, theme))
    const long = headlineSize(solutionCardStage.styles(card('Run what a change affects in a monorepo, then release it.'), profile, theme))
    expect([short, long < short]).toEqual([62, true])
  })

  it('holds still', () => {
    expect(solutionCardStage.durationMs(card('x'), profile)).toBe(0)
  })
})
