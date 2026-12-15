import type { SentAnswer } from './__test-utils__/server'
import type { HostRest } from './transport'
import { describe, expect, it } from '@hyperfrontend/testing'
import { serveLoopback } from './__test-utils__/server'
import { hostRest } from './transport'

// how: The calls of a repository at a root.
function restAt(root: string): HostRest {
  return hostRest({
    host: 'A host',
    root,
    base: '/repos/acme/app',
    token: 'a-token',
    limitPhrase: null,
    headers: { authorization: 'Bearer a-token' },
    fetch: (address, init) => fetch(address, init),
  })
}

// how: Answers a moved path with a redirect and every other path with a text.
function moved(status: number, location?: string): (request: { readonly urlPath: string }) => SentAnswer {
  return ({ urlPath }) =>
    urlPath.startsWith('/repos/') ? { status, headers: location === undefined ? {} : { location } } : { status: 200, body: 'there' }
}

describe('hostRest', () => {
  it('sends a read without a body or its type', async () => {
    let headers: unknown
    const rest = hostRest({
      host: 'A host',
      root: 'https://api.example.com',
      base: '/repos/acme/app',
      token: 'a-token',
      limitPhrase: null,
      headers: { accept: 'application/json' },
      fetch: async (_address, init) => {
        headers = { sent: init.headers, body: 'body' in init, redirect: init.redirect }
        return new Response('')
      },
    })
    await rest({ method: 'GET', path: '/pulls' })
    expect(headers).toEqual({ sent: { accept: 'application/json' }, body: false, redirect: 'manual' })
  })

  for (const status of [301, 302, 307, 308]) {
    it(`follows a read's ${status} on the same origin, as a renamed repository answers`, async () => {
      const { origin } = await serveLoopback(moved(status, '/repositories/1/pulls'))
      expect((await restAt(origin)({ method: 'GET', path: '/pulls' }))?.text).toBe('there')
    })
  }

  for (const status of [307, 308]) {
    it(`sends a write again for a ${status}, with its method and body`, async () => {
      const { origin, received } = await serveLoopback(moved(status, '/repositories/1/pulls'))
      await restAt(origin)({ method: 'POST', path: '/pulls', body: { title: 'A' } })
      expect(received[1]).toMatchObject({ method: 'POST', urlPath: '/repositories/1/pulls', body: { title: 'A' } })
    })
  }

  for (const status of [301, 302, 303]) {
    it(`refuses a write's ${status}, which would turn it into a read`, async () => {
      const { origin } = await serveLoopback(moved(status, '/repositories/1/pulls'))
      await expect(restAt(origin)({ method: 'POST', path: '/pulls', body: {} })).rejects.toMatchObject({
        kind: 'refused',
        detail: `${status}`,
      })
    })
  }

  for (const location of [undefined, 'http://[', '//user@elsewhere.example/', 'https://127.0.0.1/']) {
    it(`refuses a redirect to ${location ?? 'nowhere'}`, async () => {
      const { origin } = await serveLoopback(moved(302, location))
      await expect(restAt(origin)({ method: 'GET', path: '/pulls' })).rejects.toMatchObject({ kind: 'refused', detail: '302' })
    })
  }

  it('gives up on a chain of redirects after three', async () => {
    const { origin, received } = await serveLoopback(() => ({ status: 302, headers: { location: '/again' } }))
    const error = await restAt(origin)({ method: 'GET', path: '/pulls' }).catch((reason: unknown) => reason)
    expect({ error, asked: received.length }).toEqual({ error: expect.objectContaining({ kind: 'refused', detail: '302' }), asked: 4 })
  })

  it('names the call without its query', async () => {
    const { origin } = await serveLoopback(() => ({ status: 400 }))
    await expect(restAt(origin)({ method: 'GET', path: '/pulls?head=a' })).rejects.toThrow(
      'A host answered 400 to GET /repos/acme/app/pulls'
    )
  })

  it('rejects an answer larger than is read', async () => {
    const rest = hostRest({
      host: 'A host',
      root: 'https://api.example.com',
      base: '',
      token: 'a-token',
      limitPhrase: null,
      headers: {},
      fetch: async () => new Response(new Uint8Array(33 * 1024 * 1024)),
    })
    await expect(rest({ method: 'GET', path: '/pulls' })).rejects.toMatchObject({ kind: 'unavailable', detail: 'answer-too-large' })
  })

  it('reads a status as not there only where the request says so', async () => {
    const { origin } = await serveLoopback(() => ({ status: 404 }))
    expect(await restAt(origin)({ method: 'GET', path: '/pulls/1', absent: [404] })).toBeNull()
  })

  it('never reads a wait as not there', async () => {
    const { origin } = await serveLoopback(() => ({ status: 404, headers: { 'retry-after': '1' } }))
    await expect(restAt(origin)({ method: 'GET', path: '/pulls/1', absent: [404] })).rejects.toMatchObject({ kind: 'limited' })
  })
})
