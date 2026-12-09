import type { ExclusionReason } from './reasons'
import { describe, expect, it } from '@hyperfrontend/testing'
import { defineReasons, exclusionUntil, KNOWN_REASONS, LONGEST_WINDOW_MS } from './reasons'

const HEAD = 'Invalid reasons:'
const NOW = 1700000000000
const HOUR = 3600000
const DAY = 86400000

/** A valid reason of a service's own, which a spec changes one member of. */
const OWN: ExclusionReason = {
  code: 'scan.forge-probe',
  kind: 'exclude',
  title: 'Probed a repository path',
  description: 'No repository is served there.',
  certainty: 'definite',
  windowMs: DAY,
  after: null,
}

/**
 * Builds the reason a spec judges: the valid one with some members replaced.
 *
 * @param changes - The members to replace, of any type, as a caller with no compiler could write them.
 * @returns The reason.
 */
function ownWith(changes: Record<string, unknown>): ExclusionReason {
  return { ...OWN, ...changes } as unknown as ExclusionReason
}

/**
 * Finds a reason of the kernel's.
 *
 * @param code - The stable code of a kernel reason.
 * @returns The reason.
 */
function known(code: string): ExclusionReason {
  const found = KNOWN_REASONS.find((reason) => reason.code === code)
  if (found === undefined) {
    throw new Error(`unknown code: ${code}`)
  }
  return found
}

describe('KNOWN_REASONS', () => {
  it('gives every exclusion a certainty and a window, and every other kind neither', () => {
    expect(
      KNOWN_REASONS.filter((reason) =>
        reason.kind === 'exclude'
          ? reason.certainty === null || reason.windowMs === null
          : reason.certainty !== null || reason.windowMs !== null
      )
    ).toEqual([])
  })

  it('makes rate.exceeded take sixty refusals within ten minutes', () => {
    expect(known('rate.exceeded').after).toEqual({ count: 60, withinMs: 600000 })
  })

  it('holds no code twice', () => {
    expect(new Set(KNOWN_REASONS.map((reason) => reason.code)).size).toBe(KNOWN_REASONS.length)
  })

  it('passes its own validation', () => {
    expect(defineReasons().reasons).toHaveLength(KNOWN_REASONS.length)
  })
})

describe('defineReasons', () => {
  it('finds a reason of the kernel by its code', () => {
    expect(defineReasons().find('scan.wordpress')?.title).toBe('Asked for a WordPress path')
  })

  it('adds a service reason after the kernel ones', () => {
    expect(defineReasons([OWN]).reasons.at(-1)).toEqual(OWN)
  })

  it('finds a service reason by its code', () => {
    expect(defineReasons([OWN]).find('scan.forge-probe')?.certainty).toBe('definite')
  })

  it('answers undefined for a code it does not hold', () => {
    expect(defineReasons().find('scan.nothing')).toBeUndefined()
  })

  it('keeps a copy, so a change to the reason given leaves the catalog as it was', () => {
    const given = { ...OWN, after: { count: 3, withinMs: 60000 } }
    const catalog = defineReasons([given])
    given.after.count = 9
    expect(catalog.find('scan.forge-probe')?.after).toEqual({ count: 3, withinMs: 60000 })
  })

  it('freezes what it holds', () => {
    expect(Object.isFrozen(defineReasons([OWN]).find('scan.forge-probe'))).toBe(true)
  })

  it('refuses a list that is no array', () => {
    expect(() => defineReasons('scan.php' as unknown as ExclusionReason[])).toThrow(`${HEAD}\n  - "reasons" must be an array.`)
  })

  it('refuses a code the kernel already defines', () => {
    expect(() => defineReasons([{ ...OWN, code: 'scan.php' }])).toThrow(`${HEAD}\n  - "scan.php" is defined twice.`)
  })

  it('refuses a code given twice by the service', () => {
    expect(() => defineReasons([OWN, OWN])).toThrow(`${HEAD}\n  - "scan.forge-probe" is defined twice.`)
  })

  it.each([
    ['a code that is no text', { code: 7 }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a code of one word', { code: 'scan' }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a code of five words', { code: 'a.b.c.d.e' }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a code with a capital', { code: 'scan.Forge' }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a code that starts with a digit', { code: '1scan.forge' }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a code with an empty word', { code: 'scan..forge' }, '"reasons[0].code" must be two to four lowercase dotted words.'],
    ['a kind it does not know', { kind: 'block' }, '"reasons[0].kind" must be exclude, allow, lift or ignore.'],
    ['a title that is no text', { title: null }, '"reasons[0].title" must be 1 to 120 characters.'],
    ['an empty title', { title: '' }, '"reasons[0].title" must be 1 to 120 characters.'],
    ['a title too long', { title: 'x'.repeat(121) }, '"reasons[0].title" must be 1 to 120 characters.'],
    ['a description that is no text', { description: 1 }, '"reasons[0].description" must be at most 400 characters.'],
    ['a description too long', { description: 'x'.repeat(401) }, '"reasons[0].description" must be at most 400 characters.'],
    ['an exclusion without a certainty', { certainty: null }, '"reasons[0].certainty" must be definite or dubious.'],
    ['an allowance with a certainty', { kind: 'allow', certainty: 'definite', windowMs: null }, '"reasons[0].certainty" must be null.'],
    ['an exclusion without a window', { windowMs: null }, '"reasons[0].windowMs" must be an integer between 1000 and 2592000000.'],
    [
      'an exclusion with a window too long',
      { windowMs: LONGEST_WINDOW_MS + 1 },
      '"reasons[0].windowMs" must be an integer between 1000 and 2592000000.',
    ],
    ['an allowance with a window', { kind: 'allow', certainty: null, windowMs: DAY }, '"reasons[0].windowMs" must be null.'],
    [
      'a threshold that is no object',
      { after: 5 },
      '"reasons[0].after" must be null, or for an exclusion a count from 2 to 10000 within 1000 to 86400000 milliseconds.',
    ],
    [
      'a threshold of one',
      { after: { count: 1, withinMs: 60000 } },
      '"reasons[0].after" must be null, or for an exclusion a count from 2 to 10000 within 1000 to 86400000 milliseconds.',
    ],
    [
      'a threshold over too long',
      { after: { count: 5, withinMs: DAY + 1 } },
      '"reasons[0].after" must be null, or for an exclusion a count from 2 to 10000 within 1000 to 86400000 milliseconds.',
    ],
    [
      'an allowance with a threshold',
      { kind: 'allow', certainty: null, windowMs: null, after: { count: 5, withinMs: 60000 } },
      '"reasons[0].after" must be null, or for an exclusion a count from 2 to 10000 within 1000 to 86400000 milliseconds.',
    ],
  ])('refuses %s', (_case, changes, problem) => {
    expect(() => defineReasons([ownWith(changes)])).toThrow(`${HEAD}\n  - ${problem}`)
  })

  it.each([
    ['a dubious exclusion with a threshold', { certainty: 'dubious', after: { count: 2, withinMs: 1000 } }],
    ['an allowance', { code: 'allow.mirror', kind: 'allow', certainty: null, windowMs: null }],
    ['a lift', { code: 'lift.appeal', kind: 'lift', certainty: null, windowMs: null }],
    ['a decision that ignores', { code: 'ignored.test', kind: 'ignore', certainty: null, windowMs: null }],
    ['a code of four words', { code: 'scan.forge.repo.probe' }],
    ['a code with a digit and a hyphen', { code: 'scan.v2-probe' }],
  ])('accepts %s', (_case, changes) => {
    expect(defineReasons([ownWith(changes)]).reasons).toHaveLength(KNOWN_REASONS.length + 1)
  })

  it('lists every problem of every reason in one error', () => {
    expect(() => defineReasons([ownWith({ code: 'x', title: '' }), ownWith({ code: 'scan.other', kind: 'nope' })])).toThrow(
      [
        HEAD,
        '  - "reasons[0].code" must be two to four lowercase dotted words.',
        '  - "reasons[0].title" must be 1 to 120 characters.',
        '  - "reasons[1].kind" must be exclude, allow, lift or ignore.',
        '  - "reasons[1].certainty" must be null.',
        '  - "reasons[1].windowMs" must be null.',
      ].join('\n')
    )
  })
})

describe('exclusionUntil', () => {
  it('excludes indefinitely for a definite reason against an address that is not kin', () => {
    expect(exclusionUntil(known('scan.wordpress'), false, null, NOW)).toBeNull()
  })

  it('gives a definite reason its window against a kin address', () => {
    expect(exclusionUntil(known('scan.wordpress'), true, null, NOW)).toBe(NOW + DAY)
  })

  it('gives a dubious reason its window', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, null, NOW)).toBe(NOW + HOUR)
  })

  it('keeps an indefinite exclusion indefinite', () => {
    expect(exclusionUntil(known('rate.exceeded'), true, { since: NOW - DAY, until: null }, NOW)).toBeNull()
  })

  it('starts a fresh window after one that has passed', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, { since: NOW - 3 * HOUR, until: NOW - HOUR }, NOW)).toBe(NOW + HOUR)
  })

  it('starts a fresh window after one that ends at this instant', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, { since: NOW - HOUR, until: NOW }, NOW)).toBe(NOW + HOUR)
  })

  it('doubles an open window on a repeat', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, { since: NOW - 600000, until: NOW + 3000000 }, NOW)).toBe(NOW + 2 * HOUR)
  })

  it('keeps the reason window when it is longer than double the open one', () => {
    expect(exclusionUntil(known('manual.review'), false, { since: NOW - 60000, until: NOW + 60000 }, NOW)).toBe(NOW + 7 * DAY)
  })

  it('never doubles past thirty days', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, { since: NOW - 20 * DAY, until: NOW + 5 * DAY }, NOW)).toBe(
      NOW + LONGEST_WINDOW_MS
    )
  })

  it('never shortens an open window that already ends later than a doubled one could', () => {
    expect(exclusionUntil(known('rate.exceeded'), false, { since: NOW, until: NOW + 40 * DAY }, NOW)).toBe(NOW + 40 * DAY)
  })

  it('gives a reason with no window an exclusion that ends at once', () => {
    expect(exclusionUntil(known('allow.ci'), false, null, NOW)).toBe(NOW)
  })
})
