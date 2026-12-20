import { describe, expect, it } from '@hyperfrontend/testing'
import { NOW, QUEUED, RUN_PAGES, withMember } from './__test-utils__/documents'
import { RUN_BOUNDS } from './bounds'
import { checkWire } from './check'

describe('checkWire of the queued runs', () => {
  it.each([
    ['runs', []],
    ['runs', Array.from({ length: RUN_BOUNDS.queuedRuns }, () => QUEUED.runs[0])],
    ['runs[0].branch', null],
    ['runs[0].change', null],
    ['runs[0].change.branch', undefined],
    ['runs[0].url', null],
    ['runs[0].actor', null],
  ] as [string, unknown][])('accepts a list whose %s is %j', (member, value) => {
    expect(checkWire('queued', withMember(QUEUED, member, value))).toBeNull()
  })

  it.each([
    ['runs', Array.from({ length: RUN_BOUNDS.queuedRuns + 1 }, () => QUEUED.runs[0])],
    ['runs', null],
    ['runs[0].ref.host', 'GitHub'],
    ['runs[0].ref.attempt', 0],
    ['runs[0].commit', 'HEAD'],
    ['runs[0].branch', 'b'.repeat(256)],
    ['runs[0].change.id', 'refs/pull/218'],
    ['runs[0].trigger', 'pull_request'],
    ['runs[0].workflow', ''],
    ['runs[0].workflow', 'w'.repeat(256)],
    ['runs[0].url', 'http://ci.example.com/acme/app/runs/8128'],
    ['runs[0].actor', 'a'.repeat(129)],
    ['runs[0].queuedAt', '2026-12-06T00:00:00Z'],
  ] as [string, unknown][])('refuses a list whose %s is %j', (member, value) => {
    expect(checkWire('queued', withMember(QUEUED, member, value))).toEqual({ code: 'invalid', member })
  })

  it("holds a queued run's page to the prefix of the repository's run pages", () => {
    expect(
      checkWire('queued', withMember(QUEUED, 'runs[0].url', 'https://ci.example.com/other/app/runs/1'), { runPagePrefix: RUN_PAGES })
    ).toEqual({
      code: 'invalid',
      member: 'runs[0].url',
    })
  })

  it('holds when the run was queued to the window of the clock', () => {
    expect(checkWire('queued', QUEUED, { now: NOW + RUN_BOUNDS.behindMs + 1 })).toEqual({ code: 'invalid', member: 'runs[0].queuedAt' })
  })

  it('weighs no list of queued runs against a size', () => {
    expect(checkWire('queued', QUEUED, { bytes: Number.MAX_SAFE_INTEGER })).toBeNull()
  })
})
