import { defineForge } from '@hyperfrontend/forge/service'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { stylesheet, THEME } from './stylesheet'

describe('stylesheet', () => {
  it('writes a stylesheet Forge takes', () => {
    expect(() => defineForge({ settings: config.immutable, stylesheet: stylesheet(THEME) })).not.toThrow()
  })

  it('fetches nothing, since the policy of the pages would refuse it without a word', () => {
    expect(['url(', '@import', '@font-face'].filter((fetching) => stylesheet(THEME).includes(fetching))).toEqual([])
  })

  it('gives the dark palette to a reader whose system prefers a dark scheme', () => {
    expect(stylesheet({ ...THEME, dark: { ...THEME.dark, link: '#abcdef' } })).toContain(
      '@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--soft:#1e293b;--text:#f1f5f9;--muted:#94a3b8;--line:#334155;--link:#abcdef;'
    )
  })

  it('takes its fonts and its mark from the theme', () => {
    expect(stylesheet({ ...THEME, fonts: { ...THEME.fonts, mono: 'monospace' }, brand: { stripe: 'red', mark: 'blue' } })).toContain(
      ';--mono:monospace;--stripe:red;--mark:blue}'
    )
  })

  it('names no colour outside the theme in its rules', () => {
    expect(
      stylesheet(THEME)
        .split('\n')
        .slice(2)
        .filter((rule) => rule.includes('#'))
    ).toEqual([])
  })
})
