import { describe, expect, it } from '@hyperfrontend/testing'
import { pkg, POLICY } from './__test-utils__/samples'
import { documentFindings, renderSupportDocument } from './render'

const PACKAGES = [
  pkg('cli', { command: true, engine: '>=22.24.0' }),
  pkg('host', { engine: '>=24.24.0', dependencies: ['@hyperfrontend/cli'] }),
  pkg('reader', { engine: null, builtin: { file: 'libs/reader/src/read.ts', module: 'node:fs' } }),
  pkg('strings'),
]

describe('renderSupportDocument', () => {
  it('lists each line of the policy with its days and the lowest release it accepts', () => {
    expect(renderSupportDocument({ policy: POLICY, packages: PACKAGES })).toContain(
      [
        '| Line | Long Term Support since | End of life | Lowest release accepted |',
        '| --- | --- | --- | --- |',
        '| Node.js 22 | 2024-10-29 | 2027-04-30 | `22.24.0` |',
        '| Node.js 24 | 2025-10-28 | 2028-04-30 | `24.24.0` |',
      ].join('\n')
    )
  })

  it('lists the packages that run on Node.js with the floor each declares and why it does', () => {
    expect(renderSupportDocument({ policy: POLICY, packages: PACKAGES })).toContain(
      [
        '| Package | Floor | Why it runs on Node.js |',
        '| --- | --- | --- |',
        '| `@hyperfrontend/cli` | `>=22.24.0` | Declares a command |',
        '| `@hyperfrontend/host` | `>=24.24.0` | Depends on `@hyperfrontend/cli` |',
        '| `@hyperfrontend/reader` | none | Imports Node.js built-ins |',
      ].join('\n')
    )
  })

  it('lists the packages that import nothing of Node.js apart', () => {
    expect(renderSupportDocument({ policy: POLICY, packages: PACKAGES })).toContain(
      [
        '## Packages That Run Anywhere JavaScript Does',
        '',
        '| Package | Floor |',
        '| --- | --- |',
        '| `@hyperfrontend/strings` | `>=18.0.0` |',
      ].join('\n')
    )
  })

  it('says where the lowest floor sits and which line it moves to when that line ends', () => {
    expect(renderSupportDocument({ policy: POLICY, packages: PACKAGES })).toContain(
      'The floor is `>=22.24.0`, on Node.js 22, which reaches end of life on 2027-04-30. From that day the packages that declare it move to Node.js 24, at the newest release that line has on that day.'
    )
  })

  it('names no line to move to where the policy lists none past the floor', () => {
    expect(renderSupportDocument({ policy: { ...POLICY, lines: POLICY.lines.slice(0, 1) }, packages: PACKAGES })).toContain(
      'From that day the packages that declare it move to the next Long Term Support line.'
    )
  })

  it.each([
    ['no package runs on Node.js', [pkg('strings')]],
    ['the lowest floor sits on a line the policy does not list', [pkg('cli', { command: true })]],
  ])('says so where %s', (_what, packages) => {
    expect(renderSupportDocument({ policy: POLICY, packages })).toContain(
      'No package that runs on Node.js declares a floor on a line of `node-support.json`.'
    )
  })
})

describe('documentFindings', () => {
  it('finds nothing where the committed document is the rendered one', () => {
    expect(documentFindings('# Node.js Support\n', '# Node.js Support\n')).toEqual([])
  })

  it.each([
    ['a missing document', null, 'is missing. Regenerate it with `npx hf run tool-pipeline:node-support --write`.'],
    [
      'a document that has fallen out of step',
      '# Node.js Support\n\nEdited by hand.\n',
      'is not what node-support.json and the manifests give. Regenerate it with `npx hf run tool-pipeline:node-support --write`.',
    ],
  ])('fails %s', (_what, committed, message) => {
    expect(documentFindings(committed, '# Node.js Support\n')).toEqual([{ severity: 'error', subject: 'NODE_SUPPORT.md', message }])
  })
})
