import type { Upstream } from './upstream-check'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createSecret } from '../environment/secret'
import { forward } from './forward'
import { isHostName, upstreamIssues } from './upstream-check'

const KEY = 'k'.repeat(32)
const MINIMAL = { origin: 'https://api.example', name: 'api' }

/**
 * Lists the codes of an upstream's issues.
 *
 * @param fields - What differs from the minimal upstream.
 * @returns The codes, in order.
 */
const codes = (fields: Record<string, unknown>): string[] => upstreamIssues({ ...MINIMAL, ...fields }).map((found) => found.code)

/**
 * Reads the message `forward` throws for an upstream.
 *
 * @param value - The upstream as given.
 * @returns The message, or an empty string when nothing is thrown.
 */
const thrown = (value: unknown): string => {
  try {
    forward(value as Upstream)
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

describe('isHostName', () => {
  it.each([
    ['run-state.railway.internal', true],
    ['a', true],
    [`${'a'.repeat(63)}.example`, true],
    [`${'a'.repeat(64)}.example`, false],
    ['-api.example', false],
    ['api-.example', false],
    ['api..example', false],
    ['Api.example', false],
    ['10.0.0.1', false],
    [7, false],
  ])('judges %j a host name: %s', (value, expected) => {
    expect(isHostName(value)).toBe(expected)
  })
})

describe('upstreamIssues', () => {
  it('finds nothing wrong with a minimal upstream', () => {
    expect(upstreamIssues(MINIMAL)).toEqual([])
  })

  it.each([
    ['an origin that is no string', { origin: 7 }, 'origin-invalid'],
    ['an origin with a path', { origin: 'https://api.example/v1' }, 'origin-invalid'],
    ['an origin with a query', { origin: 'https://api.example/?a=1' }, 'origin-invalid'],
    ['an origin with a fragment', { origin: 'https://api.example/#a' }, 'origin-invalid'],
    ['an origin with credentials', { origin: 'https://user:pass@api.example' }, 'origin-invalid'],
    ['an ftp origin', { origin: 'ftp://api.example' }, 'origin-invalid'],
    ['an origin with a star', { origin: 'https://*.example' }, 'origin-invalid'],
    ['plain http to a public host', { origin: 'http://api.example' }, 'origin-plain-http'],
    ['a name in upper case', { name: 'API' }, 'name-invalid'],
    ['a name of 33 characters', { name: 'a'.repeat(33) }, 'name-invalid'],
    ['a name starting with a digit', { name: '1api' }, 'name-invalid'],
    ['plain-http hosts that are no array', { plainHttpHosts: '.railway.internal' }, 'plain-http-hosts-invalid'],
    ['17 plain-http hosts', { plainHttpHosts: Array.from({ length: 17 }, (_, index) => `h${index}.example`) }, 'plain-http-hosts-invalid'],
    ['a plain-http host in upper case', { plainHttpHosts: ['Api.example'] }, 'plain-http-host-invalid'],
    ['a plain-http host with a port', { plainHttpHosts: ['api.example:80'] }, 'plain-http-host-invalid'],
    ['a plain-http host with a star', { plainHttpHosts: ['*.example'] }, 'plain-http-host-invalid'],
    ['a plain-http host with a trailing dot', { plainHttpHosts: ['api.example.'] }, 'plain-http-host-invalid'],
    ['a plain-http host that is an IPv4 literal', { plainHttpHosts: ['10.0.0.1'] }, 'plain-http-host-invalid'],
    ['a plain-http host that is a bracketed literal', { plainHttpHosts: ['[::1]'] }, 'plain-http-host-invalid'],
    ['a plain-http host that is no string', { plainHttpHosts: [7] }, 'plain-http-host-invalid'],
    ['a key that is no secret', { key: KEY, keyHeader: 'x-gateway-key' }, 'key-invalid'],
    ['a key of 31 characters', { key: createSecret('k'.repeat(31)), keyHeader: 'x-gateway-key' }, 'key-invalid'],
    ['a key with a control character', { key: createSecret(`${'k'.repeat(32)}\n`), keyHeader: 'x-gateway-key' }, 'key-invalid'],
    ['an answer timeout of 0', { answerTimeoutMs: 0 }, 'answer-timeout-invalid'],
    ['an answer timeout of 1.5', { answerTimeoutMs: 1.5 }, 'answer-timeout-invalid'],
    ['an answer timeout of 2147483648', { answerTimeoutMs: 2147483648 }, 'answer-timeout-invalid'],
    ['a request timeout of 0', { requestTimeoutMs: 0 }, 'request-timeout-invalid'],
    ['a request timeout of 1.5', { requestTimeoutMs: 1.5 }, 'request-timeout-invalid'],
    ['a request timeout of 2147483648', { requestTimeoutMs: 2147483648 }, 'request-timeout-invalid'],
    ['a read idle timeout of 0', { readIdleTimeoutMs: 0 }, 'read-idle-timeout-invalid'],
    ['a read idle timeout of 1.5', { readIdleTimeoutMs: 1.5 }, 'read-idle-timeout-invalid'],
    ['a read idle timeout of 2147483648', { readIdleTimeoutMs: 2147483648 }, 'read-idle-timeout-invalid'],
    ['a stream idle timeout of 0', { streamIdleTimeoutMs: 0 }, 'stream-idle-timeout-invalid'],
    ['a stream idle timeout of 1.5', { streamIdleTimeoutMs: 1.5 }, 'stream-idle-timeout-invalid'],
    ['a stream idle timeout of 2147483648', { streamIdleTimeoutMs: 2147483648 }, 'stream-idle-timeout-invalid'],
    ['a body cap of -1', { maxBodyBytes: -1 }, 'max-body-bytes-invalid'],
    ['a body cap of 1.5', { maxBodyBytes: 1.5 }, 'max-body-bytes-invalid'],
    ['an idle close of 60001', { idleCloseMs: 60001 }, 'idle-close-invalid'],
    ['an unknown member', { origins: 'https://api.example' }, 'unknown-field'],
  ] as [string, Record<string, unknown>, string][])('reports %s', (_label, fields, code) => {
    expect(codes(fields)).toEqual([code])
  })

  it.each([[null], ['https://api.example'], [['https://api.example']]])('reports %j as no object, alone', (value) => {
    expect(upstreamIssues(value).map((found) => found.code)).toEqual(['upstream-not-object'])
  })

  it.each([
    ['a key without a header', { key: createSecret(KEY) }],
    ['a header without a key', { keyHeader: 'x-gateway-key' }],
    ['a header in upper case', { key: createSecret(KEY), keyHeader: 'X-Gateway-Key' }],
    ['a header of 65 characters', { key: createSecret(KEY), keyHeader: 'x'.repeat(65) }],
    ['a header with a space', { key: createSecret(KEY), keyHeader: 'x gateway' }],
    ['a header that is no string', { key: createSecret(KEY), keyHeader: 7 }],
  ] as [string, Record<string, unknown>][])('reports %s as key-header-invalid', (_label, fields) => {
    expect(codes(fields)).toEqual(['key-header-invalid'])
  })

  it.each([
    ['host'],
    ['content-length'],
    ['transfer-encoding'],
    ['connection'],
    ['keep-alive'],
    ['proxy-connection'],
    ['te'],
    ['trailer'],
    ['upgrade'],
    ['expect'],
    ['forwarded'],
    ['x-forwarded-for'],
    ['x-forwarded-host'],
    ['x-forwarded-proto'],
    ['x-forwarded-port'],
    ['x-real-ip'],
    ['proxy-authorization'],
    ['authorization'],
    ['cookie'],
  ])('refuses the key header %s', (keyHeader) => {
    expect(codes({ key: createSecret(KEY), keyHeader })).toEqual(['key-header-invalid'])
  })

  it('accepts a key with its header', () => {
    expect(codes({ key: createSecret(KEY), keyHeader: 'x-gateway-key' })).toEqual([])
  })

  it.each([
    ['http://run-state.railway.internal:8080', ['.railway.internal'], []],
    ['http://run-state.railway.internal:8080', ['railway.internal'], ['origin-plain-http']],
    ['http://railway.internal', ['.railway.internal'], ['origin-plain-http']],
    ['http://xrailway.internal', ['.railway.internal'], ['origin-plain-http']],
    ['http://evil.railway.internal.attacker.example', ['.railway.internal'], ['origin-plain-http']],
    ['http://run-state.railway.internal.:8080', ['.railway.internal'], ['origin-plain-http']],
    ['http://railway.internal', ['railway.internal'], []],
    ['http://localhost:9000', undefined, []],
    ['http://127.0.0.1:9000', undefined, []],
    ['http://[::1]:9000', undefined, []],
  ] as [string, readonly string[] | undefined, string[]][])(
    'judges %s with the plain-http hosts %j',
    (origin, plainHttpHosts, expected) => {
      expect(codes({ origin, plainHttpHosts })).toEqual(expected)
    }
  )

  it('accepts an uncapped body', () => {
    expect(codes({ maxBodyBytes: Infinity })).toEqual([])
  })

  it('accepts an idle close of 0', () => {
    expect(codes({ idleCloseMs: 0 })).toEqual([])
  })

  it('judges no scheme rule beside an invalid origin', () => {
    expect(codes({ origin: 'http://api.example/v1' })).toEqual(['origin-invalid'])
  })

  it('judges no scheme rule beside an invalid plain-http host', () => {
    expect(codes({ origin: 'http://api.example', plainHttpHosts: ['API.example'] })).toEqual(['plain-http-host-invalid'])
  })

  it('reports the issues in the order of the members, an unknown member last', () => {
    expect(
      codes({
        extra: 1,
        idleCloseMs: -1,
        maxBodyBytes: -1,
        answerTimeoutMs: 0,
        keyHeader: 'x-k',
        plainHttpHosts: 'a',
        name: 'A',
        origin: 1,
      })
    ).toEqual([
      'origin-invalid',
      'name-invalid',
      'plain-http-hosts-invalid',
      'key-header-invalid',
      'answer-timeout-invalid',
      'max-body-bytes-invalid',
      'idle-close-invalid',
      'unknown-field',
    ])
  })

  it('puts no given text in any line', () => {
    const sentinel = 'sentinel-text'
    const lines = upstreamIssues({
      origin: `https://${sentinel}.example/x`,
      name: sentinel,
      plainHttpHosts: [`${sentinel}:80`],
      key: createSecret(sentinel),
      keyHeader: `${sentinel} header`,
      [`${sentinel} member`]: sentinel,
    }).map((found) => found.line)
    expect(lines.filter((line) => line.includes(sentinel))).toEqual([])
  })
})

describe('forward options', () => {
  it('throws a TypeError for an invalid upstream', () => {
    expect(() => forward({ origin: 'ftp://api.example', name: 'api' })).toThrow(TypeError)
  })

  it('lists one line per issue under one heading', () => {
    expect(thrown({ origin: 'ftp://api.example', name: 'API' })).toBe(
      [
        'Invalid forward options:',
        '  - "origin" must be an http or https origin with no credentials, path, query or fragment.',
        '  - "name" must be 1 to 32 characters of a-z, 0-9 and "-", starting with a letter.',
      ].join('\n')
    )
  })

  it('builds a step for a sound upstream', () => {
    expect(typeof forward(MINIMAL)).toBe('function')
  })
})
