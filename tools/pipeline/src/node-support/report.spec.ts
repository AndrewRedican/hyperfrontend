import { describe, expect, it } from '@hyperfrontend/testing'
import { pkg, POLICY, TODAY } from './__test-utils__/samples'
import { findingLine, reportLines } from './report'

describe('findingLine', () => {
  it.each([
    ['error', '✖ .nvmrc must name one release of Node.js, major.minor.patch.'],
    ['warning', '⚠ .nvmrc must name one release of Node.js, major.minor.patch.'],
  ] as const)('marks a finding that is an %s', (severity, line) => {
    expect(findingLine({ severity, subject: '.nvmrc', message: 'must name one release of Node.js, major.minor.patch.' })).toBe(line)
  })
})

describe('reportLines', () => {
  it('lists the lines of the policy, the packages by whether they run on Node.js, and the findings', () => {
    expect(
      reportLines({
        policy: POLICY,
        packages: [pkg('cli', { engine: null }), pkg('strings')],
        bindings: [
          { name: '@hyperfrontend/cli', reason: 'it declares a command', through: null },
          { name: '@hyperfrontend/strings', reason: null, through: null },
        ],
        applications: [{ manifest: 'apps/demos/clock/package.json', engine: '^22.24.0 || >=24.24.0' }],
        findings: [{ severity: 'error', subject: '@hyperfrontend/cli', message: 'declares no floor.' }],
        today: TODAY,
      })
    ).toEqual([
      'node support on 2026-12-11',
      '  Node.js 22: Long Term Support since 2024-10-29, end of life on 2027-04-30, lowest release accepted 22.24.0',
      '  Node.js 24: Long Term Support since 2025-10-28, end of life on 2028-04-30, lowest release accepted 24.24.0',
      '  1 of 2 packages run on Node.js, so their floor follows the lines above',
      '    @hyperfrontend/cli no floor: it declares a command',
      '  1 of 2 packages import nothing of Node.js, so their floor is theirs to keep',
      '    @hyperfrontend/strings >=18.0.0',
      '  1 applications declare a Node.js range, each alternative of which follows the lines above',
      '    apps/demos/clock/package.json ^22.24.0 || >=24.24.0',
      '  ✖ @hyperfrontend/cli declares no floor.',
    ])
  })
})
