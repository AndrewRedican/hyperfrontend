import { describe, expect, it } from '@hyperfrontend/testing'
import { hookUrlProblem } from './url'

const OUTBOUND = ['https://hooks.acme.example', 'http://127.0.0.1:8081']

describe('hookUrlProblem', () => {
  it.each([
    ['a path and a query on a listed origin', 'https://hooks.acme.example/forge?source=a'],
    ['a listed origin alone', 'https://hooks.acme.example'],
    ['a listed origin written with its default port', 'https://hooks.acme.example:443/forge'],
    ['plain http on a listed loopback origin', 'http://127.0.0.1:8081/hook'],
    ['a URL of exactly 2,048 characters', `https://hooks.acme.example/${'a'.repeat(2048 - 'https://hooks.acme.example/'.length)}`],
  ])('takes %s', (_name, url) => {
    expect(hookUrlProblem(url, OUTBOUND)).toBeNull()
  })

  it.each([
    ['a number', 7],
    ['nothing', undefined],
    ['an empty text', ''],
    ['a path alone', '/forge'],
    ['a user in the URL', 'https://user@hooks.acme.example/forge'],
    ['a password in the URL', 'https://:secret@hooks.acme.example/forge'],
    ['a listed host as the user of another', 'https://hooks.acme.example@elsewhere.example/forge'],
    ['a URL of 2,049 characters', `https://hooks.acme.example/${'a'.repeat(2049 - 'https://hooks.acme.example/'.length)}`],
  ])('refuses %s as invalid', (_name, url) => {
    expect(hookUrlProblem(url, OUTBOUND)).toBe('invalid')
  })

  it.each([
    ['another host', 'https://elsewhere.example/forge'],
    ['a listed host over plain http', 'http://hooks.acme.example/forge'],
    ['a listed host on another port', 'https://hooks.acme.example:8443/forge'],
    ['a listed loopback origin on another port', 'http://127.0.0.1:8082/hook'],
    ['a host that only starts as a listed one', 'https://hooks.acme.example.evil.example/forge'],
    ['a listed origin in the path of another', 'https://elsewhere.example/https://hooks.acme.example'],
    ['a scheme with no origin', 'file:///etc/passwd'],
    ['an internal address the settings do not name', 'http://169.254.169.254/latest/meta-data'],
  ])('refuses %s as not allowed', (_name, url) => {
    expect(hookUrlProblem(url, OUTBOUND)).toBe('url-not-allowed')
  })

  it('allows nothing when the settings list no origin', () => {
    expect(hookUrlProblem('https://hooks.acme.example/forge', [])).toBe('url-not-allowed')
  })
})
