import { describe, expect, it } from '@hyperfrontend/testing'
import { refusalReport } from './report'

const LARGE = { reason: 'object-too-large', index: 2, size: 62914560, part: 'object' } as const
const COMMANDS = [{ ref: 'refs/heads/main' }, { ref: 'refs/tags/v1' }]
const REPORT = '001cunpack object too large\n0026ng refs/heads/main unpacker error\n0023ng refs/tags/v1 unpacker error\n0000'

describe('refusalReport', () => {
  it.each(['report-status', 'report-status-v2'])('answers %s with the report alone, byte for byte', (capability) => {
    expect(refusalReport(LARGE, COMMANDS, [capability], 52428800).toString('latin1')).toBe(REPORT)
  })

  it.each(['report-status', 'report-status-v2'])(
    'answers %s with side-band-64k: the error in band 2, the report in band 1, a flush',
    (capability) => {
      const error = '\u0002error: object 2 of the pack is 62914560 bytes; this instance takes objects of at most 52428800 bytes\n'
      const expected = `${(error.length + 4).toString(16).padStart(4, '0')}${error}${(REPORT.length + 5).toString(16).padStart(4, '0')}\u0001${REPORT}0000`
      expect(refusalReport(LARGE, COMMANDS, [capability, 'side-band-64k'], 52428800).toString('latin1')).toBe(expected)
    }
  )

  it.each(['report-status', 'report-status-v2'])('answers %s with side-band in packets of at most 995 bytes of report', (capability) => {
    const many = Array.from({ length: 40 }, (_, index) => ({ ref: `refs/heads/branch-${index}` }))
    const body = refusalReport(LARGE, many, [capability, 'side-band'], 52428800).toString('latin1')
    const lengths: number[] = []
    for (let offset = 0; offset < body.length; ) {
      const length = parseInt(body.slice(offset, offset + 4), 16)
      if (length === 0) break
      if (body[offset + 4] === '\u0001') lengths.push(length - 5)
      offset += length
    }
    expect(lengths.every((length) => length <= 995) && lengths.length > 1).toBe(true)
  })

  it('answers no report capability with no body, side band or not', () => {
    expect([refusalReport(LARGE, COMMANDS, [], 1).length, refusalReport(LARGE, COMMANDS, ['side-band-64k'], 1).length]).toEqual([0, 0])
  })

  it.each([
    [
      { reason: 'object-too-large', index: 1, size: 9, part: 'delta-base' } as const,
      'error: object 1 of the pack is a delta on a base of 9 bytes; this instance takes objects of at most 5 bytes\n',
    ],
    [
      { reason: 'object-too-large', index: 1, size: 9, part: 'delta-result' } as const,
      'error: object 1 of the pack is a delta to 9 bytes; this instance takes objects of at most 5 bytes\n',
    ],
    [{ reason: 'pack-malformed' } as const, 'error: the pack is malformed\n'],
  ])('names the refusal %j', (refusal, line) => {
    expect(refusalReport(refusal, COMMANDS, ['report-status', 'side-band-64k'], 5).toString('latin1')).toContain(line)
  })

  it('reports a malformed pack as unpack malformed pack', () => {
    expect(refusalReport({ reason: 'pack-malformed' }, [], ['report-status'], 5).toString('latin1')).toBe('001aunpack malformed pack\n0000')
  })
})
