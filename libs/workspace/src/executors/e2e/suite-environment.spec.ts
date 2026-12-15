import { describe, expect, it } from '@hyperfrontend/testing'
import { isFileTimeout, suiteEnvironment } from './suite-environment'

describe('isFileTimeout', () => {
  it('takes a positive whole number of milliseconds', () => {
    expect(isFileTimeout(300_000)).toBe(true)
  })

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, '300000', null])('refuses %p', (value) => {
    expect(isFileTimeout(value)).toBe(false)
  })
})

describe('suiteEnvironment', () => {
  const aliases = { '@hyperfrontend/testing': ['libs/testing/src/index.ts'] }

  it('names the workspace and the aliases alone for a run with no tarball and no limit', () => {
    expect(suiteEnvironment({ workspaceRoot: '/repo', aliases, tarballPath: undefined, fileTimeout: undefined })).toStrictEqual({
      HF_TEST_WORKSPACE_ROOT: '/repo',
      HF_TEST_ALIASES: '{"@hyperfrontend/testing":["libs/testing/src/index.ts"]}',
    })
  })

  it('hands the suites the tarball the run packed', () => {
    expect(
      suiteEnvironment({ workspaceRoot: '/repo', aliases, tarballPath: '/repo/tmp/e2e-packs/acme-core-1.2.0.tgz', fileTimeout: undefined })
    ).toEqual(expect.objectContaining({ HF_E2E_TARBALL: '/repo/tmp/e2e-packs/acme-core-1.2.0.tgz' }))
  })

  it('hands the test runtime the limit on a spec file', () => {
    expect(suiteEnvironment({ workspaceRoot: '/repo', aliases, tarballPath: undefined, fileTimeout: 300_000 })).toEqual(
      expect.objectContaining({ HF_TEST_FILE_TIMEOUT_MS: '300000' })
    )
  })
})
