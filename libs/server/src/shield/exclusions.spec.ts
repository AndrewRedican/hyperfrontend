import type { Exclusion, ExclusionCause } from './exclusions'
import { describe, expect, it } from '@hyperfrontend/testing'
import { compileExclusions, describeExclusion, keepableText, readSnapshot } from './exclusions'
import { defineReasons } from './reasons'

const NOW = 1765252380000
const MINUTE = 60000

/**
 * Builds an exclusion with no causes.
 *
 * @param range - The excluded range, as the shield writes it.
 * @param until - When it ends, or `null` for never.
 * @returns The exclusion.
 */
function excluded(range: string, until: number | null = null): Exclusion {
  return { range, reasons: [], since: NOW - MINUTE, until }
}

/** A cause with its evidence, as a service reports it. */
const SEEN: ExclusionCause = {
  code: 'scan.wordpress',
  at: NOW,
  evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' },
  note: null,
}

describe('keepableText', () => {
  it('replaces every character that is not printable ASCII', () => {
    expect(keepableText('/@id/\u001b[31mé\n', 200)).toBe('/@id/?[31m??')
  })

  it('keeps at most the characters asked for', () => {
    expect(keepableText('abcdef', 3)).toBe('abc')
  })
})

describe('compileExclusions', () => {
  const index = compileExclusions([
    excluded('203.0.113.7/32'),
    excluded('2001:db8:1:2::/64'),
    excluded('198.51.100.0/24'),
    excluded('2001:db8:9::1/128'),
    excluded('203.0.113.9/32', NOW),
    excluded('203.0.113.10/32', NOW + MINUTE),
    excluded('192.0.2.0/24', NOW - 1),
    excluded('not a range'),
  ])

  it('counts every exclusion whose range parses', () => {
    expect(index.size).toBe(7)
  })

  it.each([
    ['an excluded IPv4 address', '203.0.113.7', '203.0.113.7/32'],
    ['an address of an excluded IPv6 /64', '2001:db8:1:2:abcd::1', '2001:db8:1:2::/64'],
    ['an address of an excluded IPv4 network', '198.51.100.200', '198.51.100.0/24'],
    ['an excluded single IPv6 address', '2001:db8:9::1', '2001:db8:9::1/128'],
    ['an exclusion that has not ended yet', '203.0.113.10', '203.0.113.10/32'],
    ['an excluded address written in IPv6 form', '::ffff:203.0.113.7', '203.0.113.7/32'],
  ])('finds %s', (_case, address, range) => {
    expect(index.find(address, NOW)?.range).toBe(range)
  })

  it.each([
    ['an address nothing excludes', '203.0.113.8'],
    ['another address of the excluded IPv6 /128', '2001:db8:9::2'],
    ['an exclusion that ends at this instant', '203.0.113.9'],
    ['an address of a network whose exclusion has ended', '192.0.2.5'],
    ['text that is no address', 'unknown'],
  ])('finds nothing for %s', (_case, address) => {
    expect(index.find(address, NOW)).toBeNull()
  })

  it('finds a network exclusion behind an ended exclusion of the same address', () => {
    expect(compileExclusions([excluded('203.0.113.7/32', NOW - 1), excluded('203.0.113.0/24')]).find('203.0.113.7', NOW)?.range).toBe(
      '203.0.113.0/24'
    )
  })

  it('finds the network exclusion in force when an earlier one of the address has ended', () => {
    expect(compileExclusions([excluded('203.0.113.0/25', NOW - 1), excluded('203.0.113.0/24')]).find('203.0.113.7', NOW)?.range).toBe(
      '203.0.113.0/24'
    )
  })
})

describe('readSnapshot', () => {
  it('reads a whole snapshot', () => {
    expect(
      readSnapshot({
        schema: 1,
        exclusions: [{ range: '203.0.113.7', since: NOW - MINUTE, until: null, reasons: [{ ...SEEN, note: 'seen twice' }] }],
      })
    ).toEqual([{ range: '203.0.113.7/32', since: NOW - MINUTE, until: null, reasons: [{ ...SEEN, note: 'seen twice' }] }])
  })

  it('keeps an end time', () => {
    expect(readSnapshot({ schema: 1, exclusions: [{ range: '203.0.113.7/32', since: 0, until: NOW, reasons: [] }] })?.[0]?.until).toBe(NOW)
  })

  it.each([
    ['no object', 'nope'],
    ['null', null],
    ['another schema', { schema: 2, exclusions: [] }],
    ['no list', { schema: 1, exclusions: {} }],
  ])('reads nothing from %s', (_case, value) => {
    expect(readSnapshot(value)).toBeNull()
  })

  it.each([
    ['no object', 'nope'],
    ['null', null],
    ['a range that is no text', { range: 7, since: 0, until: null, reasons: [] }],
    ['a range that does not parse', { range: 'nonsense', since: 0, until: null, reasons: [] }],
    ['a start that is no time', { range: '203.0.113.7/32', since: -1, until: null, reasons: [] }],
    ['an end that is no time', { range: '203.0.113.7/32', since: 0, until: 'later', reasons: [] }],
    ['reasons that are no list', { range: '203.0.113.7/32', since: 0, until: null, reasons: 'scan.php' }],
  ])('drops an exclusion with %s and keeps the rest', (_case, entry) => {
    expect(readSnapshot({ schema: 1, exclusions: [entry, excluded('198.51.100.1/32')] })).toEqual([excluded('198.51.100.1/32')])
  })

  it.each([
    ['no object', 'scan.php'],
    ['null', null],
    ['a code that is no text', { ...SEEN, code: 7 }],
    ['a time that is no time', { ...SEEN, at: 1.5 }],
  ])('drops a cause with %s', (_case, cause) => {
    expect(readSnapshot({ schema: 1, exclusions: [{ ...excluded('203.0.113.7/32'), reasons: [cause, SEEN] }] })?.[0]?.reasons).toEqual([
      SEEN,
    ])
  })

  it.each([
    ['null', null],
    ['missing', undefined],
    ['no object', 'GET /'],
    ['a method that is no text', { ...SEEN.evidence, method: 1 }],
    ['a path that is no text', { ...SEEN.evidence, path: null }],
    ['a service that is no text', { ...SEEN.evidence, service: [] }],
  ])('reads evidence that is %s as none', (_case, evidence) => {
    expect(
      readSnapshot({ schema: 1, exclusions: [{ ...excluded('203.0.113.7/32'), reasons: [{ ...SEEN, evidence }] }] })?.[0]?.reasons[0]
        ?.evidence
    ).toBeNull()
  })

  it('reads a note that is no text as none', () => {
    expect(
      readSnapshot({ schema: 1, exclusions: [{ ...excluded('203.0.113.7/32'), reasons: [{ ...SEEN, note: 5 }] }] })?.[0]?.reasons[0]?.note
    ).toBeNull()
  })

  it('cuts what a client wrote to keepable text', () => {
    expect(
      readSnapshot({
        schema: 1,
        exclusions: [
          {
            ...excluded('203.0.113.7/32'),
            reasons: [
              {
                code: 'scan.php\u0000',
                at: NOW,
                note: 'n'.repeat(300),
                evidence: { method: 'G'.repeat(20), path: `/${'p'.repeat(300)}`, service: 'sé' },
              },
            ],
          },
        ],
      })?.[0]?.reasons[0]
    ).toEqual({
      code: 'scan.php?',
      at: NOW,
      note: 'n'.repeat(200),
      evidence: { method: 'G'.repeat(16), path: `/${'p'.repeat(199)}`, service: 's?' },
    })
  })
})

describe('describeExclusion', () => {
  const catalog = defineReasons()

  it('describes an indefinite exclusion with its evidence', () => {
    expect(describeExclusion({ range: '203.0.113.7/32', since: NOW, until: null, reasons: [SEEN] }, catalog)).toBe(
      '203.0.113.7/32 is excluded indefinitely, since 2025-12-09 03:53 UTC. Asked for a WordPress path (scan.wordpress): GET /wp-login.php on statistics, 2025-12-09 03:53 UTC.'
    )
  })

  it('describes an exclusion with an end, an operator reason and a note', () => {
    expect(
      describeExclusion(
        {
          range: '198.51.100.0/24',
          since: NOW,
          until: NOW + 7 * 86400000,
          reasons: [{ code: 'manual.review', at: NOW, evidence: null, note: 'many probes' }],
        },
        catalog
      )
    ).toBe(
      '198.51.100.0/24 is excluded until 2025-12-16 03:53 UTC, since 2025-12-09 03:53 UTC. Was excluded by the operator while a pattern is looked into (manual.review), 2025-12-09 03:53 UTC. Note: many probes'
    )
  })

  it('names a code the catalog does not know by the code itself', () => {
    expect(
      describeExclusion(
        { range: '203.0.113.7/32', since: NOW, until: null, reasons: [{ ...SEEN, code: 'scan.elsewhere', evidence: null }] },
        catalog
      )
    ).toBe(
      '203.0.113.7/32 is excluded indefinitely, since 2025-12-09 03:53 UTC. For a reason this service does not know (scan.elsewhere), 2025-12-09 03:53 UTC.'
    )
  })

  it('describes an exclusion with no causes by its range and time alone', () => {
    expect(describeExclusion(excluded('203.0.113.7/32'), catalog)).toBe(
      '203.0.113.7/32 is excluded indefinitely, since 2025-12-09 03:52 UTC.'
    )
  })
})
