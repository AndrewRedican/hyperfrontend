import type { ServiceRequest } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { artifactHeaders, contentTypeOf, isHeld } from './headers'

/**
 * Builds a read as a handler is handed one, with the `If-None-Match` given.
 *
 * @param ifNoneMatch - The header, or undefined for none.
 * @returns A request that carries only that header.
 */
function readWith(ifNoneMatch: string | undefined): ServiceRequest {
  return { headers: ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch } } as unknown as ServiceRequest
}

describe('contentTypeOf', () => {
  it.each([
    ['index.mjs', 'text/javascript; charset=utf-8'],
    ['INDEX.JS', 'text/javascript; charset=utf-8'],
    ['lib/index.cjs', 'text/javascript; charset=utf-8'],
    ['index.js.map', 'application/json; charset=utf-8'],
    ['hf-release.json', 'application/json; charset=utf-8'],
    ['style.css', 'text/css; charset=utf-8'],
    ['README.md', 'text/markdown; charset=utf-8'],
    ['notes.txt', 'text/plain; charset=utf-8'],
    ['index.d.ts', 'text/plain; charset=utf-8'],
    ['module.wasm', 'application/wasm'],
    ['icon.svg', 'image/svg+xml'],
    ['icon.png', 'image/png'],
    ['font.woff2', 'font/woff2'],
    ['index.html', 'application/octet-stream'],
    ['LICENSE', 'application/octet-stream'],
    ['v1.2/LICENSE', 'application/octet-stream'],
    ['.npmrc', 'application/octet-stream'],
    ['constructor', 'application/octet-stream'],
    ['a.constructor', 'application/octet-stream'],
  ])('serves %s as %s', (path, type) => {
    expect(contentTypeOf(path)).toBe(type)
  })
})

describe('isHeld', () => {
  it.each([
    ['the strong tag', '"abc"', '"abc"', true],
    ['the strong tag weakly', 'W/"abc"', '"abc"', true],
    ['a weak tag strongly', '"abc"', 'W/"abc"', true],
    ['the weak tag', 'W/"abc"', 'W/"abc"', true],
    ['any tag', '*', '"abc"', true],
    ['the tag in a list', '"x", "abc"', '"abc"', true],
    ['another tag', '"x"', '"abc"', false],
    ['no header', undefined, '"abc"', false],
  ])('finds %s', (_name, header, tag, held) => {
    expect(isHeld(readWith(header), tag)).toBe(held)
  })
})

describe('artifactHeaders', () => {
  it.each([
    [
      'public',
      {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: '"abc"',
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    ],
    [
      'private',
      {
        'Cache-Control': 'private, max-age=31536000, immutable',
        ETag: '"abc"',
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    ],
  ] as const)('writes the headers of a %s release', (visibility, headers) => {
    expect(artifactHeaders(visibility, 'abc', 'image/png')).toEqual(headers)
  })
})
