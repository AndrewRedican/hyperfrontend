import type { TarAccepted } from './tar'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from '@hyperfrontend/testing'
import { NPM_OWN_ARCHIVE, NPM_OWN_INSTALLED } from './__test-utils__/npm-tar.recorded'
import { CORPUS_PACKAGE_JSON, ruleCases } from './__test-utils__/tar-corpus'
import { entry, npmFile, pax, tarOf } from './__test-utils__/tar-writer'
import { MAX_TAR_FILES, readTar } from './tar'

/**
 * Lists the files of a reading as path and text, or the rule it broke.
 *
 * @param tar - The tar to read.
 * @returns What the reader made of it.
 */
function read(tar: Uint8Array): unknown {
  const reading = readTar(tar)
  return 'rule' in reading ? reading.rule : reading.files.map((file) => [file.path, Buffer.from(file.bytes).toString('utf8')])
}

// note: The entry every tar of this spec opens with.
const PACKAGE = entry('package/package.json', CORPUS_PACKAGE_JSON)

describe('readTar', () => {
  it.each(ruleCases().map((rule) => [rule.id, rule.rule, rule.tar] as const))('refuses %s as breaking the rule %s', (_id, rule, tar) => {
    expect(read(tar)).toBe(rule)
  })

  it("reads npm's own archive as npm installs it, the manifest included", () => {
    const reading = readTar(gunzipSync(Buffer.from(NPM_OWN_ARCHIVE, 'base64')))
    const files = 'rule' in reading ? reading.rule : reading.files.map((file) => file.path).sort()
    expect(files).toEqual(NPM_OWN_INSTALLED.map(([path]) => path).sort())
  })

  it.each([
    ['a whole name of 100 bytes', [entry(`package/${'n'.repeat(92)}`, 'N')], [`${'n'.repeat(92)}`, 'N']],
    ['a prefix of 155 bytes', [entry('x.js', 'X', { prefix: `package/${'p'.repeat(147)}` })], [`${'p'.repeat(147)}/x.js`, 'X']],
    [
      'a path split as npm splits it',
      [npmFile(`package/${'d'.repeat(80)}/${'f'.repeat(60)}.js`, 'S')],
      [`${'d'.repeat(80)}/${'f'.repeat(60)}.js`, 'S'],
    ],
    ['a pax header of a path alone', [pax([['path', 'package/p\u00e9.js']]), entry('package/x', 'P')], ['p\u00e9.js', 'P']],
    [
      'a pax header of a path and a size',
      [
        pax([
          ['path', 'package/a.js'],
          ['size', '1'],
        ]),
        entry('package/x', 'A'),
      ],
      ['a.js', 'A'],
    ],
    [
      'a pax header with a fractional mtime',
      [
        pax([
          ['path', 'package/a.js'],
          ['mtime', '499162500.25'],
          ['size', '1'],
        ]),
        entry('package/x', 'A'),
      ],
      ['a.js', 'A'],
    ],
    ['an empty file', [entry('package/empty.js')], ['empty.js', '']],
    ['a body of exactly one block', [entry('package/b.js', 'b'.repeat(512))], ['b.js', 'b'.repeat(512)]],
  ])('reads %s', (_name, parts, expected) => {
    expect(read(tarOf([PACKAGE, ...parts]))).toEqual([['package.json', CORPUS_PACKAGE_JSON], expected])
  })

  it('reads an archive that holds nothing but its end', () => {
    expect(read(tarOf([]))).toEqual([])
  })

  it('takes as many regular files as a manifest lists and the manifest', () => {
    const parts = Array.from({ length: MAX_TAR_FILES - 1 }, (_unused, at) => entry(`package/f${at}.js`))
    expect((readTar(tarOf([PACKAGE, ...parts])) as TarAccepted).files.length).toBe(MAX_TAR_FILES)
  })

  it('answers views of the tar, never copies', () => {
    const tar = tarOf([PACKAGE])
    const reading = readTar(tar) as TarAccepted
    expect(reading.files.map((file) => file.bytes.buffer === tar.buffer)).toEqual([true])
  })
})
