import { checkSizeReport } from '@hyperfrontend/badges/size-report'
import { promiseAllSettled } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { EVERY_ROLE, packageTarball } from './__test-utils__/tarball'
import { analyseTarball, writeReport } from './analyse'

describe('analyseTarball', () => {
  it('writes a report its own check holds', async () => {
    expect(checkSizeReport(await analyseTarball(packageTarball(EVERY_ROLE)))).toBeNull()
  })

  it('names the version, its integrity, its packed size and its files', async () => {
    const tarball = packageTarball(EVERY_ROLE)
    const report = await analyseTarball(tarball)
    expect(report.subject).toEqual({
      name: '@acme/sample',
      version: '1.2.3',
      integrity: expect.stringMatching(/^sha512-/),
      packed: tarball.length,
      unpacked: report.files.reduce((sum, file) => sum + file.raw, 0),
      files: 20,
    })
  })

  it('classifies every file, sorted by path', async () => {
    const { files } = await analyseTarball(packageTarball(EVERY_ROLE))
    expect(files.map((file) => [file.path, file.role, file.owner])).toEqual([
      ['LICENSE.md', 'licences', null],
      ['README.md', 'docs', null],
      ['THIRD_PARTY_LICENSES.txt', 'licences', null],
      ['_dependencies/@hyperfrontend/util/index.mjs', 'workspace', '@hyperfrontend/util'],
      ['_dependencies/lodash-es/pick.mjs', 'npm', 'lodash-es'],
      ['_shared/shared.cjs', 'shared', null],
      ['_shared/shared.mjs', 'shared', null],
      ['bin/tool', 'binary', null],
      ['bundle/index.iife.js', 'own', null],
      ['bundle/index.iife.min.js', 'own', null],
      ['index.cjs', 'own', null],
      ['index.d.ts', 'types', null],
      ['index.d.ts.map', 'types', null],
      ['index.mjs', 'own', null],
      ['lazy.mjs', 'own', null],
      ['package.json', 'manifest', null],
      ['styles.css', 'other', null],
      ['tools.cjs', 'own', null],
      ['tools.mjs', 'own', null],
      ['unreached.js', 'own', null],
    ])
  })

  it('measures loaded sizes only of what a consumer loads', async () => {
    const { files } = await analyseTarball(packageTarball(EVERY_ROLE))
    expect(files.filter((file) => file.loaded !== null).map((file) => file.path)).toEqual([
      '_dependencies/@hyperfrontend/util/index.mjs',
      '_dependencies/lodash-es/pick.mjs',
      '_shared/shared.cjs',
      '_shared/shared.mjs',
      'bundle/index.iife.js',
      'bundle/index.iife.min.js',
      'index.cjs',
      'index.mjs',
      'lazy.mjs',
      'tools.cjs',
      'tools.mjs',
    ])
  })

  it('takes a .min.js file as minified: its loaded sizes are its shipped ones', async () => {
    const { files } = await analyseTarball(packageTarball(EVERY_ROLE))
    const shipped = files.find((file) => file.path === 'bundle/index.iife.min.js')
    expect(shipped?.loaded).toEqual({ min: shipped?.raw, minGzip: shipped?.gzip, minBrotli: shipped?.brotli })
  })

  it('compresses no executable', async () => {
    const { files } = await analyseTarball(packageTarball(EVERY_ROLE))
    expect(files.find((file) => file.path === 'bin/tool')).toEqual(expect.objectContaining({ gzip: null, brotli: null, loaded: null }))
  })

  it('counts the require that names no literal', async () => {
    expect((await analyseTarball(packageTarball(EVERY_ROLE))).unfollowed).toBe(1)
  })

  it('bundles each entry with an import condition, in the manifest order, and none without', async () => {
    const { entries } = await analyseTarball(packageTarball(EVERY_ROLE))
    expect(entries.map((entry) => [entry.subpath, entry.bundle === null, entry.exports?.map((alone) => alone.name) ?? null])).toEqual([
      ['.', false, ['large', 'later', 'pick', 'small']],
      ['./tools', false, ['tool']],
      ['./styles', true, null],
      ['./gone', true, null],
      ['./package.json', true, null],
    ])
  })

  it("heads the report with the root bundle's minified size", async () => {
    const report = await analyseTarball(packageTarball(EVERY_ROLE))
    expect(report.headline).toEqual({ kind: 'min', entry: '.', bytes: report.entries[0]?.bundle?.min })
  })

  it('heads a package whose root has no import condition with its packed size', async () => {
    const tarball = packageTarball({
      'package.json': { name: 'plain', version: '1.0.0', exports: { require: './index.cjs' } },
      'index.cjs': 'exports.a = 1\n',
    })
    expect((await analyseTarball(tarball)).headline).toEqual({ kind: 'packed', entry: null, bytes: tarball.length })
  })

  it('skips an import condition whose file the package does not hold', async () => {
    const tarball = packageTarball({ 'package.json': { name: 'hollow', version: '1.0.0', exports: { import: './gone.mjs' } } })
    expect((await analyseTarball(tarball)).entries).toEqual([
      { subpath: '.', conditions: { import: './gone.mjs' }, bundle: null, exports: null },
    ])
  })

  it('writes the same bytes for the same tarball', async () => {
    const tarball = packageTarball(EVERY_ROLE)
    expect(writeReport(await analyseTarball(tarball))).toBe(writeReport(await analyseTarball(tarball)))
  })

  it('refuses a tarball without a manifest, and a manifest without a name or a version', async () => {
    const answers = await promiseAllSettled([
      analyseTarball(packageTarball({ 'index.mjs': '' })),
      analyseTarball(packageTarball({ 'package.json': { version: '1.0.0' } })),
    ])
    expect(answers.map((answer) => (answer.status === 'rejected' ? (answer.reason as Error).message : 'held'))).toEqual([
      'the tarball holds no package.json',
      'the manifest names no package or version',
    ])
  })
})
