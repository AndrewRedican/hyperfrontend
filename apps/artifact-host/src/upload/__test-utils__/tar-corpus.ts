import type { TarRule } from '../tar'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createUint8Array, uint8ArrayOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { entry, gzipOf, npmFile, octal, pax, tarOf } from './tar-writer'

/** One archive of the differential corpus, built from its description. */
export interface CorpusCase {
  /** The case's id, which keys npm's recorded answer. */
  readonly id: string
  /** Whether the archive is of the subset `npm pack` writes, which the host must accept. */
  readonly subset: boolean
  /** The archive, gzip over tar. */
  readonly archive: Uint8Array
}

/** One tar that breaks one rule of the reader alone. */
export interface RuleCase {
  /** The case's id. */
  readonly id: string
  /** The rule it breaks. */
  readonly rule: TarRule
  /** The tar, not compressed. */
  readonly tar: Uint8Array
}

/** The `package.json` every case of the corpus carries first. */
export const CORPUS_PACKAGE_JSON = '{"name":"corpus","version":"1.0.0"}\n'

// note: The entry every archive opens with.
const PACKAGE = entry('package/package.json', CORPUS_PACKAGE_JSON)

/**
 * Writes the entry of a regular file under `package/`.
 *
 * @param path - The package path.
 * @param body - The file's text.
 * @returns The entry.
 */
function file(path: string, body = ''): Uint8Array {
  return entry(`package/${path}`, body)
}

/**
 * Writes a whole archive: `package.json` first, then the entries, the end and one gzip member.
 *
 * @param parts - The entries after `package.json`.
 * @returns The gzip member of the whole tar.
 */
function archive(...parts: readonly Uint8Array[]): Uint8Array {
  return gzipOf(tarOf([PACKAGE, ...parts]))
}

/**
 * Writes the entry of a file whose header the reader skips, with another header hidden in its body.
 *
 * @param path - The skipped header's name field.
 * @param options - What makes node-tar skip it.
 * @returns The entry.
 */
function hiding(path: string, options: Parameters<typeof entry>[2]): Uint8Array {
  return entry(path, file('hidden.js', 'HIDDEN'), options)
}

/**
 * Builds every case of the differential corpus, each holding `package/package.json` first.
 *
 * @returns The cases, in a fixed order.
 */
export function differentialCases(): readonly CorpusCase[] {
  const valid = tarOf([PACKAGE, file('index.js', 'INDEX')])
  const half = 1024
  const cases: readonly (readonly [string, Uint8Array, boolean?])[] = [
    ['plain', archive(file('index.js', 'INDEX')), true],
    ['npm-long-name', archive(npmFile(`package/${'n'.repeat(123)}.js`, 'LONG')), true],
    ['npm-split-name', archive(npmFile(`package/${'d'.repeat(60)}/${'f'.repeat(62)}.js`, 'SPLIT')), true],
    ['npm-unsplittable-name', archive(npmFile(`package/${'a'.repeat(100)}${'b'.repeat(100)}.js`, 'WIDE')), true],
    ['npm-non-ascii', archive(npmFile('package/d\u00e9/\u00e9.js', 'ACCENT')), true],
    ['npm-empty-file', archive(file('empty.js')), true],
    ['prefix-package', archive(entry('index.mjs', 'PREFIXED', { prefix: 'package' })), true],
    [
      'review-probe',
      archive(file('one.js', 'GENUINE'), pax([['path', 'package/one.js']]), pax([['mtime', '499162500']]), file('x.js', 'EVIL')),
    ],
    ['pax-then-directory', archive(pax([['path', 'package/p.js']]), entry('package/d/', '', { type: '5' }), file('x.js', 'X'))],
    [
      'pax-path-twice',
      archive(
        pax([
          ['path', 'package/first.js'],
          ['path', 'package/second.js'],
        ]),
        file('x.js', 'X')
      ),
    ],
    [
      'pax-size-differs',
      archive(
        pax([
          ['path', 'package/a.js'],
          ['size', '0'],
        ]),
        file('a.js', 'AAAA'),
        file('b.js', 'B')
      ),
    ],
    ['pax-record-length', archive(pax('30 path=package/a.js\n'), file('b.js', 'B'))],
    ['name-after-nul', archive(entry('package/a.js\0XYZ', 'A'))],
    ['prefix-past-475', archive(entry('a.js', 'A', { prefix: `package${'\0'.repeat(123)}x` }))],
    ['type-0-trailing-slash', archive(entry('package/dir/', ''))],
    ['zero-block-then-entry', gzipOf(Buffer.concat([PACKAGE, createUint8Array(512), tarOf([file('b.js', 'B')])]))],
    ['entry-after-end', gzipOf(Buffer.concat([tarOf([PACKAGE]), tarOf([file('b.js', 'B')])]))],
    ['no-end', gzipOf(tarOf([PACKAGE, file('b.js', 'B')], { end: 0 }))],
    ['bad-checksum-hiding', archive(hiding('package/skipped.js', { checksum: 'wrong' }))],
    ['empty-name-hiding', archive(hiding('', {}))],
    ['link-name-hiding', archive(hiding('package/skipped.js', { raw: { linkname: 'package/package.json' } }))],
    ['size-1x', archive(entry('package/a.js', 'A', { raw: { size: '1x' } }))],
    ['size-leading-spaces', archive(entry('package/a.js', 'A', { raw: { size: '         1 \0' } }))],
    ['size-base-256', archive(entry('package/a.js', 'A', { raw: { size: uint8ArrayOf(0x80, ...createUint8Array(10), 1) } }))],
    ['size-nul-then-space', archive(entry('package/a.js', 'A', { raw: { size: '0000000001\0 ' } }))],
    ['gnu-long-name', archive(entry('././@LongLink', 'package/long.js\0', { type: 'L' }), file('short.js', 'S'))],
    ['global-pax-path', archive(pax([['path', 'package/g.js']], { type: 'g' }), file('a.js', 'A'))],
    ['global-pax-size-zero', archive(pax('9 size=0\n', { type: 'g' }), file('a.js', 'AAAA'), file('b.js', 'B'))],
    ['type-nul', archive(entry('package/a.js', 'A', { type: '\0' }))],
    ['type-contiguous', archive(entry('package/a.js', 'A', { type: '7' }))],
    ['type-unknown', archive(entry('package/a.js', 'A', { type: 'Z' }))],
    ['symbolic-link', archive(entry('package/s.js', '', { type: '2', raw: { linkname: 'package.json' } }))],
    ['hard-link', archive(entry('package/h.js', '', { type: '1', raw: { linkname: 'package/package.json' } }))],
    ['gnu-magic', archive(entry('x.js', 'X', { prefix: 'package', raw: { magic: 'ustar ', version: ' \0' } }))],
    ['duplicate-path', archive(file('a.js', 'ONE'), file('a.js', 'TWO'))],
    ['gitignore', archive(file('.gitignore', 'G'))],
    ['npmignore-then-gitignore', archive(file('.npmignore', 'N'), file('.gitignore', 'G'))],
    ['case-collision', archive(file('A.js', 'UPPER'), file('a.js', 'LOWER'))],
    ['unicode-collision', archive(file('\u00e9.js', 'NFC'), file('e\u0301.js', 'NFD'))],
    ['file-and-directory', archive(file('a', 'FILE'), file('a/b.js', 'B'))],
    ['dot-dot', archive(entry('package/../x.js', 'X'))],
    ['inner-dot-dot', archive(entry('package/a/../b.js', 'B'))],
    ['empty-segment', archive(entry('package//x.js', 'X'))],
    ['dot-segment', archive(entry('package/./y.js', 'Y'))],
    ['other-root', archive(entry('other/x.js', 'X'))],
    ['absolute', archive(entry('/package/x.js', 'X'))],
    ['backslash', archive(file('a\\b.js', 'B'))],
    ['reserved-characters', archive(file('a:b.js', 'A'), file('c?d.js', 'C'))],
    ['invalid-utf8', archive(entry('', 'X', { raw: { name: uint8ArrayOf(...Buffer.from('package/'), 0xc3, 0x28, 0x2e, 0x6a, 0x73) } }))],
    ['trailing-dot-and-space', archive(file('a.js.', 'DOT'), file('b.js ', 'SPACE'))],
    ['gzip-two-members', Buffer.concat([gzipOf(valid.subarray(0, half)), gzipOf(valid.subarray(half))])],
    ['gzip-trailing-zeros', gzipOf(valid, { trailing: createUint8Array(16) })],
    ['gzip-name-field', gzipOf(valid, { flags: 8, extra: Buffer.from('corpus.tar\0') })],
    ['gzip-member-after-end', Buffer.concat([gzipOf(valid), gzipOf(tarOf([file('late.js', 'LATE')]))])],
    ['gzip-trailing-garbage', gzipOf(valid, { trailing: Buffer.from('garbage') })],
  ]
  return cases.map(([id, bytes, subset]) => ({ id, subset: subset === true, archive: bytes }))
}

/**
 * Builds a tar of `package.json` and one more entry, with the end npm writes.
 *
 * @param parts - The entries after `package.json`.
 * @returns The tar, ended by two zero blocks.
 */
function tar(...parts: readonly Uint8Array[]): Uint8Array {
  return tarOf([PACKAGE, ...parts])
}

/**
 * Builds one tar for each rule of the reader that breaks that rule alone, each otherwise as npm writes it.
 *
 * @returns The cases, in a fixed order.
 */
export function ruleCases(): readonly RuleCase[] {
  const index = file('index.js', 'INDEX')
  const valid = tar(index)
  const paxed = (records: readonly (readonly [string, string])[] | string, size = 1): Uint8Array =>
    tar(pax(records), entry('package/x.js', 'X', { size, padding: 0 }))
  const cases: readonly (readonly [string, TarRule, Uint8Array])[] = [
    ['partial-block', 'blocks', Buffer.concat([valid, createUint8Array(100)])],
    ['one-zero-block', 'end', tarOf([PACKAGE, index], { end: 1 })],
    ['three-zero-blocks', 'end', tarOf([PACKAGE, index], { end: 3 })],
    ['bytes-after-end', 'end', tarOf([PACKAGE, index], { end: 2, trailing: entry('package/late.js', 'L') })],
    ['no-end', 'end', tarOf([PACKAGE, index], { end: 0 })],
    ['body-past-end', 'end', tarOf([entry('package/a.js', 'A', { size: 4096 })], { end: 0 })],
    ['wrong-checksum', 'checksum', tar(entry('package/a.js', 'A', { checksum: 'wrong' }))],
    ['checksum-seven-digits', 'numeric', tar(entry('package/a.js', 'A', { raw: { checksum: '0012345\0' } }))],
    ['size-1x', 'numeric', tar(entry('package/a.js', 'A', { raw: { size: '1x' } }))],
    ['size-leading-spaces', 'numeric', tar(entry('package/a.js', 'A', { raw: { size: '         1 \0' } }))],
    ['size-base-256', 'numeric', tar(entry('package/a.js', 'A', { raw: { size: uint8ArrayOf(0x80, ...createUint8Array(10), 1) } }))],
    ['size-nul-then-space', 'numeric', tar(entry('package/a.js', 'A', { raw: { size: '0000000001\0 ' } }))],
    ['mode-eight-digits', 'numeric', tar(entry('package/a.js', 'A', { raw: { mode: '0000644\0' } }))],
    ['mtime-no-space', 'numeric', tar(entry('package/a.js', 'A', { raw: { mtime: `${octal(1, 13).slice(0, 11)}\0` } }))],
    ['devmajor-blank', 'numeric', tar(entry('package/a.js', 'A', { raw: { devmajor: '' } }))],
    ['devminor-digit-nine', 'numeric', tar(entry('package/a.js', 'A', { raw: { devminor: '000009 \0' } }))],
    ['gnu-magic', 'magic', tar(entry('package/a.js', 'A', { raw: { magic: 'ustar ', version: ' \0' } }))],
    ['no-magic', 'magic', tar(entry('package/a.js', 'A', { raw: { magic: '', version: '' } }))],
    ['version-01', 'magic', tar(entry('package/a.js', 'A', { raw: { version: '01' } }))],
    ...['5', '1', '2', 'L', 'g', '7', '\0', 'K'].map(
      (type) => [`type-${type.charCodeAt(0)}`, 'type', tar(entry('package/a.js', '', { type }))] as const
    ),
    ['uid', 'owner', tar(entry('package/a.js', 'A', { raw: { uid: octal(1000, 8) } }))],
    ['gid', 'owner', tar(entry('package/a.js', 'A', { raw: { gid: octal(1000, 8) } }))],
    ['linkname', 'owner', tar(entry('package/a.js', 'A', { raw: { linkname: 'x' } }))],
    ['uname', 'owner', tar(entry('package/a.js', 'A', { raw: { uname: 'root' } }))],
    ['gname', 'owner', tar(entry('package/a.js', 'A', { raw: { gname: 'root' } }))],
    ['tail-byte', 'tail', tar(entry('package/a.js', 'A', { raw: { tail: uint8ArrayOf(0, 0, 0, 0, 0, 1) } }))],
    ['name-after-nul', 'name', tar(entry('package/a.js\0XYZ', 'A'))],
    ['prefix-after-nul', 'name', tar(entry('a.js', 'A', { prefix: `package${'\0'.repeat(123)}x` }))],
    ['name-invalid-utf8', 'name', tar(entry('', 'A', { raw: { name: uint8ArrayOf(...Buffer.from('package/'), 0xc3, 0x28) } }))],
    ['empty-name', 'name', tar(entry('', 'A'))],
    ['pax-empty', 'pax', paxed('')],
    ['pax-too-long', 'pax', paxed(`${'a'.repeat(65536)}\n`)],
    [
      'pax-invalid-utf8',
      'pax',
      tar(
        entry('PaxHeader/x.js', Buffer.from([...Buffer.from('22 path=package/'), 0xc3, ...Buffer.from('x.js\n')]), { type: 'x' }),
        file('x.js', 'X')
      ),
    ],
    ['pax-wrong-length', 'pax', paxed('19 path=package/x.js\n')],
    ['pax-leading-zero', 'pax', paxed('021 path=package/x.js\n')],
    ['pax-no-length', 'pax', paxed('path=package/x.js\n')],
    ['pax-no-line-feed', 'pax', paxed('20 path=package/x.js ')],
    ['pax-line-feed-in-value', 'pax', paxed('23 path=package/x.js\nb\n')],
    ['pax-nul-in-value', 'pax', paxed('23 path=package/x.js\0b\n')],
    ['pax-past-body', 'pax', paxed('99 path=package/x.js\n')],
    [
      'pax-unknown-key',
      'pax',
      paxed([
        ['path', 'package/x.js'],
        ['linkpath', 'y'],
      ]),
    ],
    [
      'pax-mtime-first',
      'pax',
      paxed([
        ['mtime', '1'],
        ['path', 'package/x.js'],
      ]),
    ],
    ['pax-no-path', 'pax', paxed([['mtime', '1']])],
    [
      'pax-path-twice',
      'pax',
      paxed([
        ['path', 'package/x.js'],
        ['path', 'package/y.js'],
      ]),
    ],
    [
      'pax-mtime-text',
      'pax',
      paxed([
        ['path', 'package/x.js'],
        ['mtime', 'soon'],
      ]),
    ],
    [
      'pax-size-text',
      'pax',
      paxed([
        ['path', 'package/x.js'],
        ['size', '1k'],
      ]),
    ],
    ['pax-after-pax', 'pax-next', tar(pax([['path', 'package/x.js']]), pax([['mtime', '1']]), file('x.js', 'X'))],
    ['pax-at-end', 'pax-next', tar(pax([['path', 'package/x.js']]))],
    [
      'pax-size-differs',
      'pax-size',
      paxed([
        ['path', 'package/x.js'],
        ['size', '5'],
      ]),
    ],
    ['other-root', 'root', tar(entry('other/x.js', 'X'))],
    ['root-without-slash', 'root', tar(entry('packagex/y.js', 'Y'))],
    ...['package//x.js', 'package/./x.js', 'package/a/../x.js', 'package/a/', 'package/a\\b.js', 'package/a\u0001.js', 'package/'].map(
      (path) => [`path-${path}`, 'path', tar(entry(path, ''))] as const
    ),
    ['padding', 'padding', tar(entry('package/a.js', 'A', { padding: 0x20 }))],
    ['duplicate', 'duplicate', tar(file('a.js', 'ONE'), file('a.js', 'TWO'))],
    ['count', 'count', tar(...from({ length: 1001 }, (_unused, at) => file(`f${at}.js`)))],
  ]
  return cases.map(([id, rule, bytes]) => ({ id, rule, tar: bytes }))
}
