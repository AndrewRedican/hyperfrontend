import { describe, expect, it } from '@hyperfrontend/testing'
import { archiveOf } from './__test-utils__/archive'
import { archiveEntry } from './archive'

describe('archiveEntry', () => {
  const files = [
    { name: 'logs/lib-a__test.log', data: 'ok\n' },
    { name: 'results-windows.json', data: '{"environment":"windows","tasks":[]}' },
  ]

  it('reads a compressed entry of an archive written as a stream', () => {
    expect(archiveEntry(archiveOf(files), 'results-windows.json')?.toString('utf8')).toBe('{"environment":"windows","tasks":[]}')
  })

  it('reads an entry kept as it is', () => {
    expect(archiveEntry(archiveOf([{ name: 'plain.txt', data: 'kept', method: 0 }]), 'plain.txt')?.toString('utf8')).toBe('kept')
  })

  it('reads an entry of an archive that ends with a comment', () => {
    expect(archiveEntry(archiveOf(files, 'uploaded by a job'), 'logs/lib-a__test.log')?.toString('utf8')).toBe('ok\n')
  })

  it('answers null for an entry the archive does not hold', () => {
    expect(archiveEntry(archiveOf(files), 'results-macos.json')).toBeNull()
  })

  it('answers null for any entry of an empty archive', () => {
    expect(archiveEntry(archiveOf([]), 'results-windows.json')).toBeNull()
  })

  it('refuses bytes that are no archive', () => {
    expect(() => archiveEntry(Buffer.from('<html>the artifact has expired</html>'), 'results-windows.json')).toThrow(
      'the bytes are no ZIP archive: they hold no end record'
    )
  })

  it('refuses bytes shorter than an end record', () => {
    expect(() => archiveEntry(Buffer.from('PK'), 'results-windows.json')).toThrow('they hold no end record')
  })

  it('refuses an archive in the ZIP64 format', () => {
    const archive = archiveOf(files)
    archive.writeUInt32LE(0xffffffff, archive.length - 22 + 16)
    expect(() => archiveEntry(archive, 'results-windows.json')).toThrow('the archive is in the ZIP64 format, which is not read')
  })

  it('refuses an archive that counts more entries than a directory holds without ZIP64', () => {
    const archive = archiveOf(files)
    archive.writeUInt16LE(0xffff, archive.length - 22 + 10)
    expect(() => archiveEntry(archive, 'results-windows.json')).toThrow('ZIP64')
  })

  it('refuses a directory that is cut short', () => {
    const archive = archiveOf(files)
    archive.writeUInt16LE(3, archive.length - 22 + 10)
    expect(() => archiveEntry(archive, 'absent.json')).toThrow("the archive's directory is cut short at entry 3 of 3")
  })

  it('refuses a directory that ends before an entry does', () => {
    const archive = archiveOf(files)
    archive.writeUInt32LE(archive.length - 10, archive.length - 22 + 16)
    expect(() => archiveEntry(archive, 'results-windows.json')).toThrow("the archive's directory is cut short at entry 1 of 2")
  })

  it('refuses an entry whose header is not where the directory places it', () => {
    const archive = archiveOf(files)
    archive.writeUInt32LE(0, 0)
    expect(() => archiveEntry(archive, 'logs/lib-a__test.log')).toThrow(
      'the archive holds no header where its directory places logs/lib-a__test.log'
    )
  })

  it('refuses an entry the directory places past the end', () => {
    const archive = archiveOf([{ name: 'a.txt', data: 'a', method: 0 }])
    const directory = archive.readUInt32LE(archive.length - 22 + 16)
    archive.writeUInt32LE(archive.length, directory + 42)
    expect(() => archiveEntry(archive, 'a.txt')).toThrow('the archive holds no header where its directory places a.txt')
  })

  it('refuses an entry longer than the bytes left', () => {
    const archive = archiveOf([{ name: 'a.txt', data: 'a', method: 0 }])
    const directory = archive.readUInt32LE(archive.length - 22 + 16)
    archive.writeUInt32LE(archive.length, directory + 20)
    expect(() => archiveEntry(archive, 'a.txt')).toThrow('a.txt is cut short in the archive')
  })

  it('refuses an entry kept by a method it does not read', () => {
    expect(() => archiveEntry(archiveOf([{ name: 'a.txt', data: 'a', method: 12 }]), 'a.txt')).toThrow(
      'a.txt is kept by method 12, which is not read'
    )
  })
})
