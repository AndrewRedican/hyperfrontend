import type { MediaProfile } from '../models/profile'
import type { SiteCardConfig } from '../models/site-card'
import type { SolutionCube } from '../models/solution-card'
import { describe, expect, it } from '@hyperfrontend/testing'
import { resolveTheme } from '../theme/resolve'
import { siteCardStage } from './stage'

const profile: MediaProfile = { id: 'card', intent: 'tests', width: 1200, height: 630, scale: 1, fps: 4 }

const theme = resolveTheme('dark', 220, undefined)

/** A triangle, enough of a plate for the markup to be read. */
const TRIANGLE: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
]

/**
 * A small cube with the plates given, lit as asked.
 *
 * @param lit - Whether each plate is lit, in order.
 * @returns The cube.
 */
function glyph(...lit: boolean[]): SolutionCube {
  return { viewBox: '0 0 10 10', faces: lit.map((on) => ({ points: TRIANGLE, lit: on, vector: [0, 1, 1, 0] as const })) }
}

/**
 * A card with two solutions, a large cube with a plate for each, one for a
 * solution the card does not list, and one no solution holds.
 *
 * @returns The configuration.
 */
function card(): SiteCardConfig {
  return {
    site: 'hyperfrontend',
    siteMark: [],
    headline: 'Build on your <own> terms.',
    lead: 'Open-source tooling.',
    solutions: [
      { id: 'forge', name: 'Forge', descriptor: 'Git hosting', hue: 28, cube: glyph(true, false) },
      { id: 'features', name: 'Features', descriptor: 'Micro-frontends', hue: 220, cube: glyph(false, false) },
    ],
    cube: {
      viewBox: '0 0 10 10',
      faces: [
        { points: TRIANGLE, solution: 'forge', vector: [0, 1, 1, 0] },
        { points: TRIANGLE, solution: 'features', vector: [0, 0, 1, 1] },
        { points: TRIANGLE, solution: 'workspace', vector: [0.5, 0, 0.5, 1] },
        { points: TRIANGLE, solution: null, vector: [0.5, 0, 0.5, 1] },
      ],
    },
  }
}

describe('the site card stage', () => {
  const markup = siteCardStage.frame({ config: card(), profile, theme, atMs: 0 })

  it('sets every word the scene gives it, escaped', () => {
    expect(
      [
        'hyperfrontend',
        'Build on your &lt;own&gt; terms.',
        'Open-source tooling.',
        'Forge',
        'Git hosting',
        'Features',
        'Micro-frontends',
      ].every((text) => markup.includes(text))
    ).toBe(true)
  })

  it('fills each listed solution’s plate of the large cube with its own gradient, and every other plate plain', () => {
    expect({
      forge: markup.includes('fill="url(#st-plate-forge)"'),
      features: markup.includes('fill="url(#st-plate-features)"'),
      unlisted: markup.includes('url(#st-plate-workspace)'),
      plain: markup.match(/fill="#334155" stroke="#0b1220" stroke-width="10"/g)?.length,
    }).toEqual({ forge: true, features: true, unlisted: false, plain: 2 })
  })

  it('lights only its own plate of each solution’s small cube', () => {
    expect(markup.match(/fill="url\(#st-glyph-forge\)"/g)?.length).toBe(1)
  })

  it('draws a small cube with no plate lit all plain', () => {
    expect(markup.includes('fill="url(#st-glyph-features)"')).toBe(false)
  })

  it('sets a soft light behind the cube for each solution', () => {
    const css = siteCardStage.styles(card(), profile, theme)
    expect([css.includes('.st-glow-forge {'), css.includes('.st-glow-features {')]).toEqual([true, true])
  })

  it('holds still', () => {
    expect(siteCardStage.durationMs(card(), profile)).toBe(0)
  })
})
