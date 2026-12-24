import { describe, expect, it } from '@hyperfrontend/testing'
import { repeatsCredential, repeatsHost } from './repeated-credential'

describe('repeatsCredential', () => {
  it.each([
    [['Authorization', 'Bearer one', 'Authorization', 'Bearer two']],
    [['Authorization', 'Bearer one', 'authorization', 'Bearer two']],
    [['AUTHORIZATION', 'Bearer one', 'Host', 'api.example', 'Authorization', 'Bearer one']],
    [['Authorization', 'Bearer one', 'Authorization', 'Basic b25lOnR3bw==', 'Authorization', 'Bearer two']],
    [['Proxy-Authorization', 'Basic b25lOnR3bw==', 'proxy-authorization', 'Basic b25lOnR3bw==']],
    [['Authorization', 'Bearer one', 'Proxy-Authorization', 'Bearer one', 'Proxy-Authorization', 'Bearer two']],
  ])('is true for %j', (rawHeaders) => {
    expect(repeatsCredential(rawHeaders)).toBe(true)
  })

  it.each([
    [[]],
    [['Host', 'api.example']],
    [['Authorization', 'Bearer one']],
    [['Authorization', 'Bearer one', 'Proxy-Authorization', 'Bearer one']],
    [['Cookie', 'a=1', 'Cookie', 'b=2']],
    [['X-Api-Key', 'one', 'X-Api-Key', 'two']],
    [['Authorization', 'Authorization']],
    [['Authorization', 'Bearer one', 'X-Note', 'Authorization']],
    [['X-Authorization', 'one', 'X-Authorization', 'two']],
  ])('is false for %j', (rawHeaders) => {
    expect(repeatsCredential(rawHeaders)).toBe(false)
  })
})

describe('repeatsHost', () => {
  it.each([[['Host', 'api.example', 'Host', 'admin.example']], [['Host', 'api.example', 'host', 'admin.example']]])(
    'is true for %j',
    (rawHeaders) => {
      expect(repeatsHost(rawHeaders)).toBe(true)
    }
  )

  it.each([[['Host', 'api.example']], [[]], [['Host', 'api.example', 'X-Note', 'host']], [['X-Note', 'Host', 'Host', 'api.example']]])(
    'is false for %j',
    (rawHeaders) => {
      expect(repeatsHost(rawHeaders)).toBe(false)
    }
  )
})
