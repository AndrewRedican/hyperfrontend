import { describe, expect, it } from 'vitest'
import { removeBadges } from './content'

const BADGES = [
  '<p align="center">',
  '  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/"><img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-nexus" alt="Coverage"></a>',
  '  <a href="https://www.hyperfrontend.dev/docs/sizes/nexus/"><img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg" alt="Size"></a>',
  '</p>',
].join('\n')

const HERO = [
  '<p align="center">',
  '  <img width="560" src="https://www.hyperfrontend.dev/media/koi-pond/hero.gif" alt="Eight framework apps in one scene">',
  '</p>',
].join('\n')

describe('removeBadges', () => {
  it('strips a centered paragraph of badges', () => {
    expect(removeBadges(`# Title\n\n${BADGES}\n\nProse.`)).not.toContain('hyperfrontend.dev/v1')
  })

  it('keeps a centered paragraph that carries a demo capture', () => {
    expect(removeBadges(`# Title\n\n${BADGES}\n\n${HERO}\n\nProse.`)).toContain('media/koi-pond/hero.gif')
  })

  it('strips a linked badge image on its own line', () => {
    expect(removeBadges('# Title\n\n[![Build](https://img.shields.io/x.svg)](https://example.com)\n\nProse.')).not.toContain(
      'img.shields.io'
    )
  })
})
