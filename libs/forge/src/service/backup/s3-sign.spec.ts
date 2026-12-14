import type { S3Request } from './s3-sign'
import { dateUTC } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { describe, expect, it } from '@hyperfrontend/testing'
import { EMPTY_SHA256, encodeKey, queryText, signS3, uriEncode } from './s3-sign'

// note: The key, the date and the bucket of the worked examples in AWS's description of Signature Version 4 for S3, whose signatures are the ones expected below.
const CREDENTIALS = {
  region: 'us-east-1',
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
}
const NOW = dateUTC(2013, 4, 24)
const SCOPE = 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request'

/**
 * Builds a request to the examples' bucket.
 *
 * @param request - What differs from a `GET` of the bucket without query, headers or body.
 * @returns A request ready to sign.
 */
function requestOf(request: Partial<S3Request>): S3Request {
  return { method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/', query: {}, headers: {}, payload: EMPTY_SHA256, ...request }
}

describe('signS3', () => {
  it('signs the documented GET of an object with a header of its own', () => {
    expect(signS3(requestOf({ path: '/test.txt', headers: { range: 'bytes=0-9' } }), CREDENTIALS, NOW)['authorization']).toBe(
      `${SCOPE}, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41`
    )
  })

  it('signs the documented PUT of an object whose key is encoded', () => {
    const request = requestOf({
      method: 'PUT',
      path: `/${encodeKey('test$file.text')}`,
      headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
      payload: '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072',
    })
    expect(signS3(request, CREDENTIALS, NOW)['authorization']).toBe(
      `${SCOPE}, SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class, Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd`
    )
  })

  it('signs the documented listing with its query', () => {
    expect(signS3(requestOf({ query: { prefix: 'J', 'max-keys': '2' } }), CREDENTIALS, NOW)['authorization']).toBe(
      `${SCOPE}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7`
    )
  })

  it('signs the documented request for a subresource without a value', () => {
    expect(signS3(requestOf({ query: { lifecycle: '' } }), CREDENTIALS, NOW)['authorization']).toBe(
      `${SCOPE}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543`
    )
  })

  it('answers the headers to send: those given, the date, the digest and the authorization, without the host', () => {
    expect(signS3(requestOf({ headers: { range: 'bytes=0-9' } }), CREDENTIALS, NOW)).toEqual({
      range: 'bytes=0-9',
      'x-amz-content-sha256': EMPTY_SHA256,
      'x-amz-date': '20130524T000000Z',
      authorization: expect.stringContaining('Signature='),
    })
  })
})

describe('uriEncode', () => {
  it('keeps the unreserved characters', () => {
    expect(uriEncode('AZaz09-._~')).toBe('AZaz09-._~')
  })

  it('encodes every other byte, the ones encodeURIComponent keeps among them', () => {
    expect(uriEncode("a b/c!'()*é")).toBe('a%20b%2Fc%21%27%28%29%2A%C3%A9')
  })
})

describe('encodeKey', () => {
  it('encodes each segment and keeps the slashes', () => {
    expect(encodeKey('sets/a b/c$d')).toBe('sets/a%20b/c%24d')
  })
})

describe('queryText', () => {
  it('is empty for no pair', () => {
    expect(queryText({})).toBe('')
  })

  it('writes the pairs in the order of their encoded names', () => {
    expect(queryText({ uploads: '', prefix: 'a/b', 'max-keys': '1' })).toBe('max-keys=1&prefix=a%2Fb&uploads=')
  })
})

describe('EMPTY_SHA256', () => {
  it('is the SHA-256 of no bytes', () => {
    expect(EMPTY_SHA256).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
})
