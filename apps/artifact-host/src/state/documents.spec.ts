import type { JsonValue } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { documentBytes, isDigestPointer, isPathDocument, isReleaseSummary, isUsageDocument } from './documents'

// note: A SHA-256 the documents may hold.
const DIGEST = 'a'.repeat(64)

/** A summary as the host writes one. */
const SUMMARY = {
  schema: 1,
  version: '1.0.0',
  package: '@acme/clock-shell',
  release: DIGEST,
  tarball: DIGEST,
  visibility: 'public',
  files: 3,
  bytes: 141,
  manifestSize: 400,
  tarballSize: 700,
  receivedAt: 1796601600000,
}

/** A path document as the host writes one. */
const PATH = { schema: 1, path: 'index.mjs', size: 22, sha256: DIGEST }

describe('isReleaseSummary', () => {
  it.each([
    ['a summary', SUMMARY, true],
    ['a private summary', { ...SUMMARY, visibility: 'private' }, true],
    ['null', null, false],
    ['an array', [SUMMARY], false],
    ['a text', 'summary', false],
    ['a summary of another schema', { ...SUMMARY, schema: 2 }, false],
    ['a summary with a member more', { ...SUMMARY, extra: 1 }, false],
    ['a summary without its tarball', { ...SUMMARY, tarball: undefined }, false],
    ['a version that is no text', { ...SUMMARY, version: 1 }, false],
    ['a package that is no text', { ...SUMMARY, package: null }, false],
    ['a release that is no digest', { ...SUMMARY, release: 'A'.repeat(64) }, false],
    ['a tarball that is no digest', { ...SUMMARY, tarball: 'a' }, false],
    ['a visibility of no kind', { ...SUMMARY, visibility: 'internal' }, false],
    ['a negative count', { ...SUMMARY, files: -1 }, false],
    ['a fractional size', { ...SUMMARY, tarballSize: 1.5 }, false],
  ])('tells %s', (_name, value, expected) => {
    expect(isReleaseSummary(value as JsonValue)).toBe(expected)
  })
})

describe('isPathDocument', () => {
  it.each([
    ['a path document', PATH, true],
    ['a path that is no text', { ...PATH, path: 7 }, false],
    ['a size that is no count', { ...PATH, size: '22' }, false],
    ['a digest that is no digest', { ...PATH, sha256: 'z'.repeat(64) }, false],
    ['a document with a member less', { schema: 1, path: 'index.mjs', size: 22 }, false],
  ])('tells %s', (_name, value, expected) => {
    expect(isPathDocument(value as JsonValue)).toBe(expected)
  })
})

describe('isDigestPointer', () => {
  it.each([
    ['a pointer', { schema: 1, name: 'clock', version: '1.0.0' }, true],
    ['a name that is no text', { schema: 1, name: 1, version: '1.0.0' }, false],
    ['a version that is no text', { schema: 1, name: 'clock', version: null }, false],
  ])('tells %s', (_name, value, expected) => {
    expect(isDigestPointer(value as JsonValue)).toBe(expected)
  })
})

describe('isUsageDocument', () => {
  it.each([
    ['a count', { schema: 1, bytes: 0 }, true],
    ['a negative count', { schema: 1, bytes: -1 }, false],
    ['a count of no schema', { bytes: 0, other: 1 }, false],
  ])('tells %s', (_name, value, expected) => {
    expect(isUsageDocument(value as JsonValue)).toBe(expected)
  })
})

describe('documentBytes', () => {
  it('measures a document as JSON in UTF-8', () => {
    expect(documentBytes({ schema: 1, path: 'é' })).toBe(24)
  })
})
