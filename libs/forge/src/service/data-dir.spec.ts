import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import {
  dataLayout,
  isRestoring,
  markRestoring,
  prepareDataDirectory,
  readInstanceMark,
  repositoryDirectory,
  unmarkRestoring,
  writeInstanceMark,
} from './data-dir'

describe('the data directory', () => {
  const temp = useTempDir()

  it('makes its subdirectories and an empty global configuration', () => {
    prepareDataDirectory(temp.path)
    expect({
      entries: readdirSync(temp.path).sort(),
      config: temp.read('git-home/gitconfig'),
      hooks: readdirSync(temp.resolve('git-home/hooks')),
    }).toEqual({
      entries: ['git-home', 'repositories', 'tmp', 'trash'],
      config: '',
      hooks: [],
    })
  })

  it('empties tmp at boot and leaves the rest', () => {
    temp.writeTree({ 'tmp/half.git/HEAD': 'x', 'tmp/bundle': 'x', 'repositories/a.git/HEAD': 'x' })
    prepareDataDirectory(temp.path)
    expect({ tmp: readdirSync(temp.resolve('tmp')), kept: temp.exists('repositories/a.git/HEAD') }).toEqual({ tmp: [], kept: true })
  })

  it('refuses a directory that does not exist', () => {
    expect(() => prepareDataDirectory(temp.resolve('missing'))).toThrow('FORGE_DATA_DIR must name an existing directory.')
  })

  it('refuses a file', () => {
    expect(() => prepareDataDirectory(temp.write('file', 'x'))).toThrow('FORGE_DATA_DIR must name an existing directory.')
  })

  it('refuses a directory a restore has not finished', () => {
    markRestoring(dataLayout(temp.path))
    expect(() => prepareDataDirectory(temp.path)).toThrow(
      'FORGE_DATA_DIR holds a restore that has not finished: if none is running, restore the set again, into an empty directory'
    )
  })

  it('makes nothing in a directory a restore has not finished', () => {
    markRestoring(dataLayout(temp.path))
    expect(() => {
      try {
        prepareDataDirectory(temp.path)
      } catch {
        throw new Error(readdirSync(temp.path).join())
      }
    }).toThrow(/^restore-incomplete$/)
  })

  it('refuses a second restore the mark of the first', () => {
    markRestoring(dataLayout(temp.path))
    expect(() => markRestoring(dataLayout(temp.path))).toThrow('EEXIST')
  })

  it('is restoring from the mark of a restore to its removal', () => {
    const layout = dataLayout(temp.path)
    const before = isRestoring(layout)
    markRestoring(layout)
    const during = isRestoring(layout)
    unmarkRestoring(layout)
    expect({ before, during, after: isRestoring(layout) }).toEqual({ before: false, during: true, after: false })
  })

  it('names a repository by its id', () => {
    expect(repositoryDirectory(dataLayout(temp.path), 'ab')).toBe(temp.resolve('repositories', 'ab.git'))
  })

  it('reads no mark from a directory without one', () => {
    expect(readInstanceMark(dataLayout(temp.path))).toBeNull()
  })

  it('fails the read of a mark that is there and cannot be read', () => {
    mkdirSync(dataLayout(temp.path).mark)
    expect(() => readInstanceMark(dataLayout(temp.path))).toThrow()
  })

  it('reads back the mark it wrote', () => {
    const layout = dataLayout(temp.path)
    writeInstanceMark(layout, { tenant: 'acme', instance: 'a'.repeat(32) })
    expect({ mark: readInstanceMark(layout), text: readFileSync(layout.mark, 'utf8') }).toEqual({
      mark: { tenant: 'acme', instance: 'a'.repeat(32) },
      text: `{"schema":1,"tenant":"acme","instance":"${'a'.repeat(32)}"}\n`,
    })
  })

  it.each([
    ['text that is not JSON', 'nope'],
    ['a list', '[]'],
    ['another schema', `{"schema":2,"tenant":"acme","instance":"${'a'.repeat(32)}"}`],
    ['a member too many', `{"schema":1,"tenant":"acme","instance":"${'a'.repeat(32)}","x":1}`],
    ['a tenant that is not text', `{"schema":1,"tenant":1,"instance":"${'a'.repeat(32)}"}`],
    ['a short id', '{"schema":1,"tenant":"acme","instance":"abc"}'],
    ['null', 'null'],
  ])('refuses a mark of %s', (_name, text) => {
    temp.write('instance.json', text)
    expect(() => readInstanceMark(dataLayout(temp.path))).toThrow('is not the mark of a Forge instance.')
  })
})
