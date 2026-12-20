import { describe, expect, it } from 'vitest'
import { DOCS } from './__test-utils__/docs'
import { NO_DOCS, exportDocs, packageOfSpecifier } from './docs'

describe('exportDocs', () => {
  it('links an export the reference holds, with its kind', () => {
    expect(exportDocs(DOCS, './service', 'runForge')).toEqual({ kind: 'function', href: '/docs/libraries/forge/service/#api-runForge' })
  })

  it('links nowhere for an export the reference does not hold', () => {
    expect(exportDocs(DOCS, './service', 'restore')).toEqual({ kind: null, href: null })
  })

  it('links nowhere for an entry point without documentation', () => {
    expect(exportDocs(DOCS, './worker', 'runForge')).toEqual({ kind: null, href: null })
  })

  it('links nowhere on a page built without documentation', () => {
    expect(exportDocs(NO_DOCS, '.', 'forge')).toEqual({ kind: null, href: null })
  })
})

describe('packageOfSpecifier', () => {
  it.each([
    ['@hyperfrontend/server/kernel', '@hyperfrontend/server'],
    ['@hyperfrontend/server', '@hyperfrontend/server'],
    ['rollup/parseAst', 'rollup'],
    ['rollup', 'rollup'],
    ['node:fs', 'node:fs'],
  ])('reads %s as %s', (specifier, name) => {
    expect(packageOfSpecifier(specifier)).toBe(name)
  })
})
