import type { GuideIndexEntry } from '@/lib/guides'
import { describe, expect, it } from 'vitest'
import { guideOffer, jobTitle } from './pitch-guides'

/**
 * A guide index entry carrying only what an offer reads.
 * @param overrides - The fields that differ from a tested how-to
 * @returns An entry the resolver can make an offer from
 */
function entry(overrides: Partial<GuideIndexEntry>): GuideIndexEntry {
  return {
    slug: 'mirror-a-repository-with-github',
    route: '/docs/guides/mirror-a-repository-with-github',
    title: 'How to mirror a repository with GitHub',
    estMinutes: 15,
    verification: { kind: 'authored', verifiedAgainst: '@hyperfrontend/forge@0.6.0', verifiedOn: '2026-12-19' },
    ...overrides,
  } as GuideIndexEntry
}

describe('jobTitle', () => {
  it('drops the how-to lead and capitalises the job', () => {
    expect(jobTitle('How to fix "Converting circular structure to JSON"')).toBe('Fix "Converting circular structure to JSON"')
  })

  it('leaves a title that already names the job', () => {
    expect(jobTitle('Set up a monorepo and test only what changed')).toBe('Set up a monorepo and test only what changed')
  })
})

describe('guideOffer', () => {
  it('offers a tested guide with the day its examples last ran', () => {
    expect(guideOffer('mirror-a-repository-with-github', [entry({})])).toEqual({
      title: 'Mirror a repository with GitHub',
      href: '/docs/guides/mirror-a-repository-with-github',
      minutes: 15,
      proof: 'Tested December 19, 2026',
    })
  })

  it('names the demo a demo-backed guide runs in', () => {
    const guide = entry({ verification: { kind: 'demo', source: 'apps/demos/koi-pond/host/src/scene/koi-sessions.ts' }, demo: 'koi-pond' })
    expect(guideOffer(guide.slug, [guide])?.proof).toBe('Runs in the Koi Pond demo')
  })

  it('falls back to shipped demo code when the demo is not in the catalogue', () => {
    const guide = entry({ verification: { kind: 'demo', source: 'apps/demos/elsewhere.ts' } })
    expect(guideOffer(guide.slug, [guide])?.proof).toBe('Runs in shipped demo code')
  })

  it('makes no offer when the guide corpus has not been generated', () => {
    expect(guideOffer('mirror-a-repository-with-github', [])).toBeNull()
  })
})
