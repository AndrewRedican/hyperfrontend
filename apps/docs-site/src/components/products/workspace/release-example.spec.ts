import { describe, expect, it } from 'vitest'
import { releaseRows } from './release-example'
import { EXAMPLE_COMMITS, EXAMPLE_VERSION } from './workspace-content'

describe('releaseRows', () => {
  it('works out each example commit the way the version flow does', () => {
    expect(releaseRows(EXAMPLE_COMMITS, EXAMPLE_VERSION).map((row) => [row.bump, row.version])).toEqual([
      ['patch', '2.4.2'],
      ['minor', '2.5.0'],
      ['major', '3.0.0'],
      ['none', null],
    ])
  })

  it('reads a breaking-change footer as a major release', () => {
    expect(releaseRows(['refactor(api): split the router\n\nBREAKING CHANGE: routes move'], '1.2.3')[0]?.version).toBe('2.0.0')
  })

  it('refuses a starting point that is not a version', () => {
    expect(() => releaseRows(EXAMPLE_COMMITS, 'latest')).toThrow('not a version')
  })
})
