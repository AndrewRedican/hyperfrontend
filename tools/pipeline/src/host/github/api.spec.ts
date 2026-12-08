import { forgeError } from '@hyperfrontend/forge'
import { describe, expect, it } from '@hyperfrontend/testing'
import { answeredError, apiUrlOf, asForgeError, githubHeaders, serverUrlOf } from './api'

describe('githubHeaders', () => {
  it('carries the token and the API version', () => {
    expect(githubHeaders('t0k')).toEqual({
      accept: 'application/vnd.github+json',
      authorization: 'Bearer t0k',
      'content-type': 'application/json',
      'x-github-api-version': '2022-11-28',
    })
  })
})

describe('apiUrlOf', () => {
  it.each([
    [{}, 'https://api.github.com'],
    [{ GITHUB_API_URL: 'https://ghe.test/api/v3' }, 'https://ghe.test/api/v3'],
  ])('reads %j as %s', (env, root) => {
    expect(apiUrlOf(env)).toBe(root)
  })
})

describe('serverUrlOf', () => {
  it.each([
    [{}, 'https://github.com'],
    [{ GITHUB_SERVER_URL: 'https://ghe.test' }, 'https://ghe.test'],
  ])('reads %j as %s', (env, root) => {
    expect(serverUrlOf(env)).toBe(root)
  })
})

describe('answeredError', () => {
  it.each([
    [403, 'refused'],
    [422, 'refused'],
    [429, 'limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('reads the status %s as %s', (status, kind) => {
    expect(answeredError('GET', 'u', status)).toMatchObject({ kind, message: `GET u answered ${status}`, detail: String(status) })
  })
})

describe('asForgeError', () => {
  it('keeps a forge error as it is', () => {
    const error = forgeError('refused', 'no')
    expect(asForgeError(error)).toBe(error)
  })

  it('reads an error as unavailable with its message', () => {
    expect(asForgeError(new Error('fetch failed'))).toMatchObject({ kind: 'unavailable', message: 'fetch failed' })
  })

  it('reads anything else as unavailable with its text', () => {
    expect(asForgeError('offline')).toMatchObject({ kind: 'unavailable', message: 'offline' })
  })
})
