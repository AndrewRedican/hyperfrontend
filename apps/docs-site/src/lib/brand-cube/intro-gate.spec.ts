import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTRO_ATTRIBUTE, INTRO_ATTRIBUTE_NAME, INTRO_SEEN_KEY, introWanted } from './intro-gate'

/**
 * Stands in for `matchMedia`, which jsdom lacks.
 * @param reduced - Whether the reader prefers reduced motion
 */
function preferReducedMotion(reduced: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce') }))
}

describe('introWanted', () => {
  beforeEach(() => {
    sessionStorage.clear()
    preferReducedMotion(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('plays on a first visit', () => {
    expect(introWanted()).toBe(true)
  })

  it('stays put once this session has seen it', () => {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1')
    expect(introWanted()).toBe(false)
  })

  it('stays put under reduced motion', () => {
    preferReducedMotion(true)
    expect(introWanted()).toBe(false)
  })

  it('stays put with the data saver on', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    expect(introWanted()).toBe(false)
  })
})

describe('the intro marker', () => {
  it('names the same attribute in the dataset and in the stylesheet', () => {
    document.documentElement.dataset[INTRO_ATTRIBUTE] = 'pending'
    expect(document.documentElement.getAttribute(INTRO_ATTRIBUTE_NAME)).toBe('pending')
  })
})

describe('claimIntro', () => {
  beforeEach(() => {
    vi.resetModules()
    sessionStorage.clear()
    preferReducedMotion(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts the construction on the first claim', async () => {
    const gate = await import('./intro-gate')
    expect(gate.claimIntro(100, 4750)).toBe(100)
  })

  it('gives a remount the start it already has while the construction plays', async () => {
    const gate = await import('./intro-gate')
    gate.claimIntro(100, 4750)
    expect(gate.claimIntro(2000, 4750)).toBe(100)
  })

  it('reports nothing once the construction is over', async () => {
    const gate = await import('./intro-gate')
    gate.claimIntro(100, 4750)
    expect(gate.claimIntro(5000, 4750)).toBeNull()
  })

  it('marks the session the moment the construction starts', async () => {
    const gate = await import('./intro-gate')
    gate.claimIntro(100, 4750)
    expect(sessionStorage.getItem(INTRO_SEEN_KEY)).toBe('1')
  })

  it('never starts once the session has seen it', async () => {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1')
    const gate = await import('./intro-gate')
    expect(gate.claimIntro(100, 4750)).toBeNull()
  })
})
