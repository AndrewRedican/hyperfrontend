import type { AddressInfo } from 'node:net'
import type { FakeGithub } from '../../src/__test-utils__/fake-github'
import type { FakeNpm } from '../../src/__test-utils__/fake-npm'
import { createServer } from 'node:http'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createFakeGithub } from '../../src/__test-utils__/fake-github'
import { createFakeNpm } from '../../src/__test-utils__/fake-npm'

/** npm and GitHub, served over HTTP on the loopback interface from the fakes the unit specs use. */
export interface ServedUpstream {
  /** The fake npm, which a suite changes as it goes. */
  readonly npm: FakeNpm
  /** The fake GitHub. */
  readonly github: FakeGithub
  /** Where npm's registry answers. */
  readonly npmRegistry: string
  /** Where npm's download counts answer. */
  readonly npmDownloads: string
  /** Where GitHub's API answers. */
  readonly repositoryApi: string
  /** Stops serving. */
  close(): Promise<void>
}

/**
 * Serves a fake npm and a fake GitHub on a free port of the loopback interface: each request is handed to the fake its path names, with
 * its headers, and the fake's answer is written back.
 *
 * @param frontier - The newest day the fake npm has counted.
 * @returns The fakes and their addresses.
 */
export async function serveUpstream(frontier: string): Promise<ServedUpstream> {
  const npm = createFakeNpm(frontier)
  const github = createFakeGithub()
  let origin = ''
  const server = createServer((request, response) => {
    const url = `${origin}${request.url ?? ''}`
    const headers: Record<string, string> = {}
    for (const [name, value] of entries(request.headers)) if (typeof value === 'string') headers[name] = value
    const fake = (request.url ?? '').startsWith('/github/') ? github : npm
    void fake
      .fetch(url, { signal: new AbortController().signal, headers: { ...headers, 'If-None-Match': headers['if-none-match'] ?? '' } })
      .then(async (answer) => {
        const body = Buffer.from(await answer.arrayBuffer())
        const sent: Record<string, string> = {}
        answer.headers.forEach((value, name) => {
          sent[name] = value
        })
        response.writeHead(answer.status, sent).end(body)
      })
  })
  // why: port 0 lets the operating system pick a free port, and the loopback interface keeps the listener off the network
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    npm,
    github,
    npmRegistry: `${origin}/registry`,
    npmDownloads: `${origin}/downloads`,
    repositoryApi: `${origin}/github`,
    close: () => {
      // why: the service's client keeps its connection open, and a server waits for every open connection before it closes
      server.closeAllConnections()
      return createPromise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
