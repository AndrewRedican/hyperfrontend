import { BUNDLE, PACKAGE } from '@/components/api-reference/__test-utils__/bundle'
import { describe, expect, it } from 'vitest'
import { renderApiReferenceMarkdown } from './api-markdown'

const bundle = renderApiReferenceMarkdown(BUNDLE, {
  packageName: PACKAGE,
  subpath: 'bundle',
  libraryHref: '/docs/libraries/pkg/',
  describeEntry: (subpath) => (subpath === 'bundle/worker' ? 'Runs one bundle in a child process.' : null),
}) as string
const worker = renderApiReferenceMarkdown(BUNDLE, {
  packageName: PACKAGE,
  subpath: 'bundle/worker',
  libraryHref: '/docs/libraries/pkg/',
}) as string

describe('entry point counterpart', () => {
  it('leads with the module description and a contents line', () => {
    expect(bundle.split('\n').slice(0, 5)).toEqual([
      '## API Reference',
      '',
      'Bundles a library.',
      '',
      'Contents: 1 function, 1 interface, 1 type, 1 variable, 2 names re-exported, 1 entry point.',
    ])
  })

  it('lists the entry points below with their README lead', () => {
    expect(bundle).toContain(
      '- [`@hyperfrontend/pkg/bundle/worker`](/docs/libraries/pkg/bundle/worker/): Runs one bundle in a child process.'
    )
  })

  it('lists re-exported names under the entry that documents them', () => {
    expect(bundle).toContain(
      '- [`@hyperfrontend/pkg/bundle/worker`](/docs/libraries/pkg/bundle/worker/): [`encrypt`](/docs/libraries/pkg/bundle/worker/#api-encrypt), [`runExecutor`](/docs/libraries/pkg/bundle/worker/#api-runExecutor)'
    )
  })

  it('documents the type beside a value of the same name under one heading', () => {
    expect(bundle.split('\n').filter((line) => /^#+ Mode/.test(line))).toEqual(['#### Mode', '##### Mode (type)'])
  })

  it('names the other names a declaration is exported under', () => {
    expect(bundle).toContain('_Also exported as `Thing`._')
  })

  it('says what an interface extends and leaves its external members out', () => {
    expect(bundle).toContain(
      'Extends `Window`; the 1 members it inherits from outside this package are documented there, not repeated here.'
    )
  })

  it('marks the default export', () => {
    expect(worker).toContain('#### runExecutor\n\n_Default export._')
  })

  it('names the declared name of a renamed export', () => {
    expect(worker).toContain('#### ValidationResult\n\n_Declared as `CommitValidationResult`._')
  })

  it("renders a function a factory makes with its signature and the constant's documentation", () => {
    expect(worker).toContain(
      '```typescript\nfunction encrypt(data: string): string\n```\n\nEncrypts a payload.\n\n**Parameters**\n\n| Name | Type | Description |\n| --- | --- | --- |\n| `data` | `string` | The payload |'
    )
  })

  it('is absent for a folder that is no entry point', () => {
    expect(renderApiReferenceMarkdown(BUNDLE, { packageName: PACKAGE, subpath: 'browser' })).toBeNull()
  })
})
