import { describe, expect, it } from '@hyperfrontend/testing'
import { collidingPath, collisionKey, isReleasePath, pathProblem } from './paths'

describe('isReleasePath', () => {
  it.each([
    ['a/b.js', true],
    ['p\u00e9.js', true],
    ['', false],
    ['a//b.js', false],
    ['./a.js', false],
    ['a/../b.js', false],
    ['a/', false],
    ['/a.js', false],
    ['a\\b.js', false],
    ['a\u0001.js', false],
    ['a\u007f.js', false],
    ['a\ud800.js', false],
    ['a\ufffd.js', false],
  ])('holds %j to the manifest rule', (path, expected) => {
    expect(isReleasePath(path)).toBe(expected)
  })
})

describe('pathProblem', () => {
  it.each([
    ['index.mjs', null],
    ['lib/chunk-a1b2.js', null],
    ['a'.repeat(512), null],
    ['a'.repeat(513), 'path-too-long'],
    ['"'.repeat(256), 'path-unportable'],
    ['"'.repeat(257), 'path-too-long'],
    ['\u00e9'.repeat(256), null],
    ['\u00e9'.repeat(257), 'path-too-long'],
    ...['\u061c', '\u200e', '\u200f', '\u2028', '\u2029', '\u202a', '\u202e', '\u2066', '\u2069'].map(
      (character) => [`a${character}.js`, 'path-unservable'] as const
    ),
    ...['<', '>', ':', '"', '|', '?', '*'].map((character) => [`a${character}b.js`, 'path-unportable'] as const),
    ['a.js.', 'path-unportable'],
    ['dir./a.js', 'path-unportable'],
    ['a.js ', 'path-unportable'],
    ['dir /a.js', 'path-unportable'],
    ...[
      'CON',
      'con',
      'Prn.txt',
      'aux.js',
      'NUL',
      'CONIN$',
      'conout$.log',
      'COM0',
      'com9.js',
      'LPT1',
      'lpt9',
      'COM\u00b9',
      'lpt\u00b2.x',
      'LPT\u00b3',
    ].map((name) => [`dir/${name}`, 'path-unportable'] as const),
    ['console.js', null],
    ['com10.js', null],
    ['a/nul/b.js', 'path-unportable'],
    ['PROGRA~1/a.js', 'path-unportable'],
    ['a~b.js', null],
    ['.gitignore', 'path-unportable'],
    ['lib/.gitignore', 'path-unportable'],
    ['.gitignore/a.js', null],
    ['.npmignore', null],
  ])('finds what is wrong with %j', (path, expected) => {
    expect(pathProblem(path)).toBe(expected)
  })
})

describe('collisionKey', () => {
  it('folds case and Unicode normal form as node-tar does', () => {
    expect([collisionKey('A.js'), collisionKey('\u00e9.js'), collisionKey('\u00c9.JS')]).toEqual(['A.JS', 'E\u0301.JS', 'E\u0301.JS'])
  })
})

describe('collidingPath', () => {
  it.each([
    ['distinct paths', ['index.mjs', 'lib/a.js', 'package.json'], null],
    ['paths sharing a directory in two cases', ['A/x.js', 'a/y.js'], null],
    ['two cases of one name', ['A.js', 'a.js'], 1],
    ['two normal forms of one name', ['\u00e9.js', 'e\u0301.js'], 1],
    ['a name the manifest holds', ['HF-RELEASE.JSON'], 0],
    ['a file and a directory of one name', ['a', 'a/b.js'], 0],
    ['a directory and a file of one name in two cases', ['A/b.js', 'a'], 1],
    ["a directory of the manifest's name", ['hf-release.json/x.js'], 0],
    ['the first of two collisions', ['b', 'b/c.js', 'X.js', 'x.js'], 0],
  ])('finds %s', (_name, paths, expected) => {
    expect(collidingPath(paths)).toBe(expected)
  })
})
