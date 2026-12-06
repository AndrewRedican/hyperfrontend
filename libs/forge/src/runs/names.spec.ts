import type { RunStateName } from './names'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isRunStateName } from './names'

describe('isRunStateName', () => {
  it.each([
    ['tenant', 'acme-app'],
    ['tenant', `a${'b'.repeat(62)}`],
    ['host', 'github'],
    ['host', `a${'1'.repeat(15)}`],
    ['run', '8127'],
    ['run', 'pipeline_8127.retry-1'],
    ['attempt', '1'],
    ['attempt', '999'],
    ['leg', 'linux'],
    ['leg', 'windows-2025'],
    ['project', '@hyperfrontend/hf-link'],
    ['project', 'lib-forge'],
    ['change', '218'],
    ['change', 'feature_1.2-rc'],
  ] as [RunStateName, string][])('accepts the %s name %s', (kind, value) => {
    expect(isRunStateName(kind, value)).toBe(true)
  })

  it.each([
    ['tenant', ''],
    ['tenant', '-acme'],
    ['tenant', 'Acme'],
    ['tenant', 'a'.repeat(64)],
    ['host', 'git-hub'],
    ['host', '1ci'],
    ['host', 'a'.repeat(17)],
    ['run', ''],
    ['run', '81/27'],
    ['run', '8'.repeat(65)],
    ['attempt', '0'],
    ['attempt', '07'],
    ['attempt', '1000'],
    ['attempt', '1.5'],
    ['leg', 'Linux'],
    ['leg', '-linux'],
    ['leg', 'l'.repeat(33)],
    ['project', ''],
    ['project', 'lib forge'],
    ['project', 'p'.repeat(129)],
    ['change', ''],
    ['change', 'refs/pull/7'],
    ['change', '7'.repeat(65)],
    ['leg', 'linux\n'],
  ] as [RunStateName, string][])('refuses the %s name %j', (kind, value) => {
    expect(isRunStateName(kind, value)).toBe(false)
  })
})
