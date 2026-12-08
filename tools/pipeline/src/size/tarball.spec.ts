import type { TarEntryDraft } from './__test-utils__/tarball'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from '@hyperfrontend/testing'
import { paxBody, tarball } from './__test-utils__/tarball'
import { readNpmTarball } from './tarball'

/** A path longer than the 100 bytes of a ustar name, which splits at a slash into the prefix field. */
const LONG = `package/${'d'.repeat(60)}/${'e'.repeat(60)}/file.mjs`

describe('readNpmTarball', () => {
  it('reads every regular file under package/, its prefix and its pax path joined', () => {
    const bytes = tarball([
      { path: 'package/package.json', content: '{}' },
      { path: LONG, content: 'export {}' },
      { path: `package/${'p'.repeat(130)}.mjs`, content: 'a', pax: true },
      { path: 'package/empty.txt', content: '' },
    ])
    expect(readNpmTarball(bytes).files.map((file) => [file.path, file.bytes.length])).toEqual([
      ['package.json', 2],
      [LONG.slice('package/'.length), 9],
      [`${'p'.repeat(130)}.mjs`, 1],
      ['empty.txt', 0],
    ])
  })

  it("answers npm's integrity and the packed size", () => {
    const bytes = tarball([{ path: 'package/package.json', content: '{}' }])
    expect(readNpmTarball(bytes)).toEqual(
      expect.objectContaining({ packed: bytes.length, integrity: expect.stringMatching(/^sha512-[A-Za-z0-9+/]{86}==$/) })
    )
  })

  it.each([
    ['bytes that are not gzip', Buffer.from('plain'), 'not gzip'],
    ['an archive that never ends', gzipSync(Buffer.alloc(0)), 'no end blocks'],
    ['a header that is not ustar', tarball([{ path: 'package/a.js', content: 'a', magic: 'gnu  ' }]), 'a header that is not ustar'],
    ['a directory', tarball([{ path: 'package/dir/', content: '', type: '5' }]), 'an entry of type 5'],
    ['a link', tarball([{ path: 'package/link', content: '', type: '2' }]), 'an entry of type 2'],
    ['a path outside package/', tarball([{ path: 'other/a.js', content: 'a' }]), 'the path other/a.js'],
    ['a path that climbs', tarball([{ path: 'package/../a.js', content: 'a' }]), 'the path package/../a.js'],
    [
      'a path twice',
      tarball([
        { path: 'package/a.js', content: 'a' },
        { path: 'package/a.js', content: 'b' },
      ]),
      'the path package/a.js',
    ],
    ['one end block', tarball([{ path: 'package/a.js', content: 'a' }], 1), 'a malformed end'],
    ['data after the end', gzipSync(Buffer.concat([Buffer.alloc(1024), Buffer.from('x'), Buffer.alloc(511)])), 'a malformed end'],
  ])('refuses %s', (_, bytes, said) => {
    expect(() => readNpmTarball(bytes)).toThrow(`not a tarball npm packs: ${said}`)
  })

  it.each([
    ['a pax record of the wrong length', [{ path: 'package/PaxHeader/a', content: '5 a=b\n', type: 'x' }], 'a malformed pax record'],
    ['a pax header of other records', [{ path: 'package/PaxHeader/a', content: '8 a=bcd\n', type: 'x' }], 'a pax header of other records'],
    [
      'two pax headers in a row',
      [
        { path: 'package/PaxHeader/a', content: paxBody('package/a', 1), type: 'x' },
        { path: 'package/PaxHeader/a', content: paxBody('package/a', 1), type: 'x' },
      ],
      'two pax headers in a row',
    ],
    [
      'a pax header that names nothing after it',
      [{ path: 'package/PaxHeader/a', content: paxBody('package/a', 1), type: 'x' }],
      'a malformed end',
    ],
  ] as [string, TarEntryDraft[], string][])('refuses %s', (_, drafts, said) => {
    expect(() =>
      readNpmTarball(tarball([...drafts, ...(said === 'a malformed end' ? [] : [{ path: 'package/a', content: 'a' }])]))
    ).toThrow(`not a tarball npm packs: ${said}`)
  })
})
