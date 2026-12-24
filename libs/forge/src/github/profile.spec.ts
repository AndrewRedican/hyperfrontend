import { describe, expect, it } from '@hyperfrontend/testing'
import { uploadsOf } from './profile'

describe('uploadsOf', () => {
  it.each([
    ['github.com', 'https://api.github.com', 'https://uploads.github.com'],
    ['an account of GHE.com', 'https://api.acme.ghe.com', 'https://uploads.acme.ghe.com'],
    ['a GitHub Enterprise Server', 'https://github.example.com/api/v3', 'https://github.example.com/api/uploads'],
    ['a GitHub Enterprise Server mounted below a path', 'https://example.com/git/api/v3', 'https://example.com/git/api/uploads'],
    ['a proxy', 'https://proxy.example.com/github', 'https://proxy.example.com/github'],
    ['a name that only looks like GitHub', 'https://api.github.com.example.com', 'https://api.github.com.example.com'],
    ['github.com over plain HTTP', 'http://api.github.com', 'http://api.github.com'],
  ])('answers where %s takes files', (_what, root, uploads) => {
    expect(uploadsOf(root)).toBe(uploads)
  })
})
