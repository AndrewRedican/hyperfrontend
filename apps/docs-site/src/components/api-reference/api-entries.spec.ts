import type { TypeDocNode, TypeDocOutput } from './types'
import { describe, expect, it } from 'vitest'
import { BUNDLE, PACKAGE } from './__test-utils__/bundle'
import {
  declarationAnchors,
  entryAnchors,
  entryModel,
  folderEntries,
  landingAnchors,
  landingModel,
  missingEntryModules,
  modulesBelow,
  pageAnchors,
  symbolRoutes,
} from './api-entries'
import { collectModules, groupByKind, groupMembers } from './api-exports'

const modules = collectModules(BUNDLE)

/**
 * The exports of one module of the fixture, by name.
 *
 * @param subpath - The module's subpath
 * @returns Each export by its exported name
 */
function exportsOf(subpath: string): Record<string, TypeDocNode> {
  const module = modules.find((candidate) => candidate.name === (subpath === '' ? PACKAGE : `${PACKAGE}/${subpath}`))
  return Object.fromEntries((module?.exports ?? []).map((node) => [node.name, node]))
}

describe('resolved exports', () => {
  it('renders a renamed re-export under the name its entry exports, keeping the declared name', () => {
    const { ValidationResult } = exportsOf('bundle/worker')
    expect({ name: ValidationResult?.name, declaredName: ValidationResult?.declaredName }).toEqual({
      name: 'ValidationResult',
      declaredName: 'CommitValidationResult',
    })
  })

  it('marks a declaration exported beside its default as the default export, once', () => {
    expect(Object.keys(exportsOf('bundle/worker')).filter((name) => name === 'runExecutor' || name === 'default')).toEqual(['runExecutor'])
  })

  it('records the default export on its named twin', () => {
    expect(exportsOf('bundle/worker')['runExecutor']?.isDefaultExport).toBe(true)
  })

  it('lists a second name for one declaration as an alias', () => {
    expect(exportsOf('bundle')['SafeThing']?.exportAliases).toEqual(['Thing'])
  })

  it('merges a value and a type of one name into one entry, the value first', () => {
    const { Mode } = exportsOf('bundle')
    expect({ kind: Mode?.kind, partner: Mode?.partner?.kind }).toEqual({ kind: 32, partner: 2097152 })
  })

  it('lists a constant holding a function with the functions', () => {
    expect(groupByKind(Object.values(exportsOf('bundle'))).functions.map((node) => node.name)).toEqual(['encrypt', 'run', 'runExecutor'])
  })

  it('keeps a default export with no named twin under its own name', () => {
    const data: TypeDocOutput = { ...BUNDLE, children: [{ id: 1, name: 'main', variant: 'declaration', kind: 64, flags: {} }] }
    const lone = {
      ...BUNDLE.children?.[2],
      children: [{ id: 9, name: 'default', variant: 'reference' as const, kind: 4194304, flags: {}, target: 1 }],
    }
    const [only] = collectModules({ ...data, children: [...(data.children ?? []), lone as TypeDocNode] })
    expect(only?.exports.map((node) => [node.name, node.isDefaultExport])).toEqual([['main', true]])
  })
})

describe('groupMembers', () => {
  it('leaves out members inherited from an external base', () => {
    expect(groupMembers(exportsOf('bundle')['Options'] as TypeDocNode).methods).toEqual([])
  })
})

describe('entryModel', () => {
  const model = entryModel(BUNDLE, PACKAGE, 'bundle')

  it('documents the declarations no entry below exports', () => {
    expect(model?.own.map((node) => node.name).sort()).toEqual(['Mode', 'Options', 'SafeThing', 'run'])
  })

  it('lists what an entry below owns by name, with the name the owner anchors', () => {
    expect(model?.reexports.map(({ name, owner, ownerName }) => [name, owner.name, ownerName])).toEqual([
      ['runExecutor', `${PACKAGE}/bundle/worker`, 'runExecutor'],
      ['encrypt', `${PACKAGE}/bundle/worker`, 'encrypt'],
    ])
  })

  it('lists the entry points below', () => {
    expect(model?.children.map((child) => child.name)).toEqual([`${PACKAGE}/bundle/worker`])
  })

  it('is null for a subpath with no module', () => {
    expect(entryModel(BUNDLE, PACKAGE, 'browser')).toBeNull()
  })
})

describe('modulesBelow', () => {
  it('lists the entry points inside a folder that is no entry point', () => {
    expect(modulesBelow(modules, PACKAGE, 'browser').map((module) => module.name)).toEqual([`${PACKAGE}/browser/twin`])
  })
})

describe('folderEntries', () => {
  it('lists the entry points inside a folder that holds some', () => {
    expect(folderEntries(modules, PACKAGE, 'browser').map((module) => module.name)).toEqual([`${PACKAGE}/browser/twin`])
  })

  it('lists the platform twins a shared folder is named after', () => {
    expect(folderEntries(modules, PACKAGE, 'twin').map((module) => module.name)).toEqual([
      `${PACKAGE}/browser/twin`,
      `${PACKAGE}/node/twin`,
    ])
  })

  it('lists nothing for a folder no entry is inside or named after', () => {
    expect(folderEntries(modules, PACKAGE, 'missing')).toEqual([])
  })
})

describe('entryAnchors', () => {
  it('anchors own declarations with their members and parameters, aliases and re-exported names', () => {
    expect([...entryAnchors(entryModel(BUNDLE, PACKAGE, 'bundle') as NonNullable<ReturnType<typeof entryModel>>)].sort()).toEqual([
      'api-Mode',
      'api-Options',
      'api-Options-prop-name',
      'api-SafeThing',
      'api-Thing',
      'api-encrypt',
      'api-run',
      'api-run-param-config',
      'api-runExecutor',
    ])
  })
})

describe('declarationAnchors', () => {
  it('anchors the parameters of a function a factory makes', () => {
    expect(declarationAnchors(exportsOf('bundle/worker')['encrypt'] as TypeDocNode)).toEqual(['api-encrypt', 'api-encrypt-param-data'])
  })
})

describe('landingModel', () => {
  const pages = landingModel(modules)

  it('documents each declaration once, under its home module', () => {
    expect(pages.map((page) => [page.module.name, page.own.map(({ node }) => node.name)])).toEqual([
      [PACKAGE, ['rootOnly']],
      [`${PACKAGE}/browser/twin`, ['twin']],
      [`${PACKAGE}/bundle`, ['run', 'Options', 'Mode', 'SafeThing']],
      [`${PACKAGE}/bundle/worker`, ['runExecutor', 'encrypt', 'ValidationResult']],
      [`${PACKAGE}/node/twin`, ['twin']],
    ])
  })

  it('leaves the second twin without anchors', () => {
    expect(pages.flatMap((page) => page.own.filter(({ node }) => node.name === 'twin').map(({ anchored }) => anchored))).toEqual([
      true,
      false,
    ])
  })

  it('anchors a renamed listing under the name its module exports', () => {
    expect(pages[0]?.listed.find((listing) => listing.name === 'CommitValidationResult')).toEqual(
      expect.objectContaining({ ownerName: 'ValidationResult', anchored: true })
    )
  })

  it('anchors a listing whose name a full declaration already holds nowhere else', () => {
    expect(pages[0]?.listed.find((listing) => listing.name === 'run')?.anchored).toBe(false)
  })

  it('gives every exported name an anchor', () => {
    const anchors = landingAnchors(pages)
    const names = modules.flatMap((module) => module.exports.flatMap((node) => [node.name, ...(node.exportAliases ?? [])]))
    expect(names.filter((name) => !anchors.has(`api-${name}`))).toEqual([])
  })
})

describe('symbolRoutes', () => {
  const routes = symbolRoutes(BUNDLE, PACKAGE, '/docs/libraries/pkg/')

  it('sends a name to the deepest entry exporting it', () => {
    expect([routes['run'], routes['runExecutor'], routes['rootOnly']]).toEqual([
      '/docs/libraries/pkg/bundle/',
      '/docs/libraries/pkg/bundle/worker/',
      '/docs/libraries/pkg/',
    ])
  })

  it('sends a name two entries share at the same depth to the landing page', () => {
    expect(routes['twin']).toBe('/docs/libraries/pkg/')
  })

  it('sends every name of a single-entry package to its landing page', () => {
    const single: TypeDocOutput = { ...BUNDLE, children: [{ id: 1, name: 'only', variant: 'declaration', kind: 64, flags: {} }] }
    expect(symbolRoutes(single, PACKAGE, '/docs/libraries/pkg/')).toEqual({ only: '/docs/libraries/pkg/' })
  })
})

describe('pageAnchors', () => {
  it('reads an entry page from its model', () => {
    expect(pageAnchors(BUNDLE, PACKAGE, 'bundle/worker')?.has('api-ValidationResult')).toBe(true)
  })

  it('is null for a page with no reference', () => {
    expect(pageAnchors(BUNDLE, PACKAGE, 'browser')).toBeNull()
  })

  it('reads a single-entry landing page from its declarations', () => {
    const single: TypeDocOutput = { ...BUNDLE, children: [{ id: 1, name: 'only', variant: 'declaration', kind: 64, flags: {} }] }
    expect([...(pageAnchors(single, PACKAGE, '') ?? [])]).toEqual(['api-only'])
  })
})

describe('missingEntryModules', () => {
  it('names the exported subpaths the bundle has no module for', () => {
    expect(missingEntryModules(BUNDLE, PACKAGE, ['', 'bundle', 'browser'])).toEqual(['browser'])
  })

  it('accepts a single-entry bundle for a package with one entry', () => {
    expect(missingEntryModules({ ...BUNDLE, children: [] }, PACKAGE, [''])).toEqual([])
  })

  it('names every subpath when a package with several entries produced no modules', () => {
    expect(missingEntryModules({ ...BUNDLE, children: [] }, PACKAGE, ['', 'a'])).toEqual(['', 'a'])
  })

  it('names a missing root', () => {
    expect(missingEntryModules({ ...BUNDLE, children: BUNDLE.children?.slice(1) }, PACKAGE, [''])).toEqual([''])
  })
})
