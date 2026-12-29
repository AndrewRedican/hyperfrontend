import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { writeFixtures } from '../../__test-utils__/write-fixtures'
import { detectConfigs, findConfigFile, getConfigPaths, clearConfigDetectionCache } from './detect'

const FIXTURES_DIR = writeFixtures()
const MINIMAL_PROJECT = resolve(FIXTURES_DIR, 'minimal-project')
const MONOREPO = resolve(FIXTURES_DIR, 'monorepo')
describe('detectConfigs', () => {
  it('detects package.json in project', () => {
    const configs = detectConfigs(MINIMAL_PROJECT)

    expect(configs.some((c) => c.type === 'package.json')).toBe(true)
  })

  it('detects tsconfig.json in project', () => {
    const configs = detectConfigs(MINIMAL_PROJECT)

    expect(configs.some((c) => c.type === 'tsconfig')).toBe(true)
  })

  it('detects nx.json in monorepo', () => {
    const configs = detectConfigs(MONOREPO)

    expect(configs.some((c) => c.type === 'nx')).toBe(true)
  })

  it('detects project.json in nested directories', () => {
    const configs = detectConfigs(MONOREPO, undefined, { maxDepth: 10 })

    expect(configs.some((c) => c.type === 'project.json')).toBe(true)
  })

  it('filters by specific types', () => {
    const configs = detectConfigs(MINIMAL_PROJECT, ['package.json'])

    expect(configs.map((c) => c.type)).toEqual(['package.json'])
  })

  it('returns config info with pattern details', () => {
    const configs = detectConfigs(MINIMAL_PROJECT, ['package.json'])

    expect(configs[0]).toEqual(
      expect.objectContaining({ matchedPattern: 'package.json', info: expect.objectContaining({ format: 'json' }) })
    )
  })
})

describe('findConfigFile', () => {
  it('finds package.json in project', () => {
    const result = findConfigFile(MINIMAL_PROJECT, 'package.json')

    expect(result).toBe(join(MINIMAL_PROJECT, 'package.json'))
  })

  it('finds tsconfig.json in project', () => {
    const result = findConfigFile(MINIMAL_PROJECT, 'tsconfig')

    expect(result).toContain('tsconfig.json')
  })

  it('returns null for missing config', () => {
    const result = findConfigFile(MINIMAL_PROJECT, 'nx')

    expect(result).toBeNull()
  })

  it('finds nx.json in monorepo', () => {
    const result = findConfigFile(MONOREPO, 'nx')

    expect(result).toContain('nx.json')
  })
})

describe('getConfigPaths', () => {
  it('returns patterns for package.json type', () => {
    const paths = getConfigPaths('package.json')

    expect(paths).toContain('package.json')
  })

  it('returns multiple patterns for tsconfig type', () => {
    const paths = getConfigPaths('tsconfig')

    expect(paths).toEqual(['tsconfig.json', 'tsconfig.*.json'])
  })

  it('returns empty array for unknown type', () => {
    // lint-disable-next-line typescript/no-explicit-any
    const paths = getConfigPaths('unknown' as any)

    expect(paths).toEqual([])
  })
})

describe('detectConfigs - caching', () => {
  beforeEach(() => {
    clearConfigDetectionCache()
  })

  it('returns cached results on subsequent calls', () => {
    const result1 = detectConfigs(MINIMAL_PROJECT)

    const result2 = detectConfigs(MINIMAL_PROJECT)

    expect(result1).toEqual(result2)
  })

  it('skips cache when skipCache option is true', () => {
    const result1 = detectConfigs(MINIMAL_PROJECT)

    const result2 = detectConfigs(MINIMAL_PROJECT, undefined, { skipCache: true })

    expect(result1.length).toBe(result2.length)
  })

  it('uses different cache keys for different types', () => {
    const allConfigs = detectConfigs(MINIMAL_PROJECT)
    const tsConfigs = detectConfigs(MINIMAL_PROJECT, ['tsconfig'])

    expect(allConfigs.length).toBeGreaterThan(tsConfigs.length)
  })

  it('uses different cache keys for different options', () => {
    const result1 = detectConfigs(MINIMAL_PROJECT, undefined, { maxDepth: 1 })
    const result2 = detectConfigs(MINIMAL_PROJECT, undefined, { maxDepth: 10 })

    expect(result2).not.toBe(result1)
  })
})

describe('detectConfigs - edge cases', () => {
  const tempDir = useTempDir({ prefix: 'detect-test-', scope: 'all' })

  it('handles empty directory', () => {
    const configs = detectConfigs(tempDir.path)

    expect(configs).toEqual([])
  })

  it('detects exact config file match', () => {
    mkdirSync(join(tempDir.path, 'exact-test'), { recursive: true })
    writeFileSync(join(tempDir.path, 'exact-test', 'tsconfig.json'), '{}')

    const configs = detectConfigs(join(tempDir.path, 'exact-test'), ['tsconfig'], { skipCache: true })

    expect(configs.map((c) => c.path)).toEqual(['tsconfig.json'])
  })

  it('detects eslint flat config', () => {
    mkdirSync(join(tempDir.path, 'eslint-test'), { recursive: true })
    writeFileSync(join(tempDir.path, 'eslint-test', 'eslint.config.js'), 'module.exports = []')

    const configs = detectConfigs(join(tempDir.path, 'eslint-test'), ['eslint'])

    expect(configs.some((c) => c.path === 'eslint.config.js')).toBe(true)
  })

  it('detects nested config files with recursive pattern', () => {
    mkdirSync(join(tempDir.path, 'nested-config', 'packages', 'lib'), { recursive: true })
    writeFileSync(join(tempDir.path, 'nested-config', 'packages', 'lib', 'project.json'), '{}')

    const configs = detectConfigs(join(tempDir.path, 'nested-config'), ['project.json'], { maxDepth: 10, skipCache: true })

    expect(configs.map((c) => c.path)).toEqual(expect.arrayContaining([expect.stringContaining('project.json')]))
  })

  it('does not duplicate configs when patterns match same file', () => {
    mkdirSync(join(tempDir.path, 'no-dup-test'), { recursive: true })
    writeFileSync(join(tempDir.path, 'no-dup-test', 'package.json'), '{}')

    const configs = detectConfigs(join(tempDir.path, 'no-dup-test'), ['package.json'])

    const packageJsonConfigs = configs.filter((c) => c.type === 'package.json')
    expect(packageJsonConfigs.length).toBe(1)
  })

  it('handles unknown config type gracefully', () => {
    // lint-disable-next-line typescript/no-explicit-any
    const configs = detectConfigs(MINIMAL_PROJECT, ['unknown-type' as any])

    expect(configs).toEqual([])
  })

  it('respects includeHidden option', () => {
    mkdirSync(join(tempDir.path, 'hidden-test', '.hidden-dir'), { recursive: true })
    writeFileSync(join(tempDir.path, 'hidden-test', '.hidden-dir', 'tsconfig.json'), '{}')

    const withHidden = detectConfigs(join(tempDir.path, 'hidden-test'), ['tsconfig'], {
      includeHidden: true,
      maxDepth: 10,
    })

    const withoutHidden = detectConfigs(join(tempDir.path, 'hidden-test'), ['tsconfig'], {
      includeHidden: false,
      maxDepth: 10,
      skipCache: true,
    })

    expect(withHidden.length).toBeGreaterThanOrEqual(withoutHidden.length)
  })
})

describe('findConfigFile - edge cases', () => {
  const tempDir = useTempDir({ prefix: 'detect-test-', scope: 'all' })

  it('returns null for unknown config type', () => {
    // lint-disable-next-line typescript/no-explicit-any
    const result = findConfigFile(MINIMAL_PROJECT, 'unknown' as any)

    expect(result).toBeNull()
  })

  it('finds config using exact pattern first', () => {
    mkdirSync(join(tempDir.path, 'exact-pattern'), { recursive: true })
    writeFileSync(join(tempDir.path, 'exact-pattern', 'package.json'), '{}')

    const result = findConfigFile(join(tempDir.path, 'exact-pattern'), 'package.json')

    expect(result).toContain('package.json')
  })

  it('finds config using glob pattern', () => {
    mkdirSync(join(tempDir.path, 'glob-pattern'), { recursive: true })
    writeFileSync(join(tempDir.path, 'glob-pattern', 'eslint.config.cjs'), 'module.exports = []')

    const result = findConfigFile(join(tempDir.path, 'glob-pattern'), 'eslint')

    expect(result).toContain('eslint.config.cjs')
  })

  it('returns null when config file does not exist', () => {
    mkdirSync(join(tempDir.path, 'no-config'), { recursive: true })

    const result = findConfigFile(join(tempDir.path, 'no-config'), 'tsconfig')

    expect(result).toBeNull()
  })
})

describe('detectConfigs with a wildcard pattern', () => {
  const tempDir = useTempDir({ prefix: 'detect-wildcard-test-' })

  it('finds a TypeScript config named by a wildcard pattern', () => {
    writeFileSync(join(tempDir.path, 'tsconfig.lib.json'), '{}')

    expect(detectConfigs(tempDir.path, ['tsconfig'], { skipCache: true }).map((config) => config.path)).toEqual(['tsconfig.lib.json'])
  })

  it('finds an environment file that git ignores', () => {
    writeFileSync(join(tempDir.path, '.gitignore'), '.env.local\n')
    writeFileSync(join(tempDir.path, '.env.local'), 'API_URL=http://localhost\n')

    expect(detectConfigs(tempDir.path, ['env'], { skipCache: true }).map((config) => config.path)).toEqual(['.env.local'])
  })

  it('leaves hidden wildcard matches out when hidden files are excluded', () => {
    writeFileSync(join(tempDir.path, '.env.local'), 'API_URL=http://localhost\n')

    expect(detectConfigs(tempDir.path, ['env'], { skipCache: true, includeHidden: false })).toEqual([])
  })
})

describe('findConfigFile with a wildcard pattern', () => {
  const tempDir = useTempDir({ prefix: 'find-wildcard-test-' })

  it('finds an environment file that git ignores', () => {
    writeFileSync(join(tempDir.path, '.gitignore'), '.env.local\n')
    writeFileSync(join(tempDir.path, '.env.local'), 'API_URL=http://localhost\n')

    expect(findConfigFile(tempDir.path, 'env')).toBe(join(tempDir.path, '.env.local'))
  })
})
