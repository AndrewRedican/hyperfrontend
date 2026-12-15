import type { HostRecord } from './record'
import { describe, expect, it } from '@hyperfrontend/testing'
import { HOSTS } from './__test-utils__/hosts'
import { serveLoopback } from './__test-utils__/server'
import { environmentAt, standInFor, TOKEN } from './__test-utils__/stand-in'

const UNKNOWN_COMMIT = '0123456789abcdef0123456789abcdef01234567'

for (const host of HOSTS) {
  const { expected, records, requests, base } = host

  describe(`change requests on ${host.name}: find`, () => {
    it('answers the open one whose head is the branch', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.find(expected.open.head.branch)).toEqual(expected.open)
    })

    it("passes over a fork's branch of the same name that is listed first", async () => {
      const sameName = host.onBranch(records.fork, expected.open.head.branch)
      const { changes } = await standInFor(host, { records: [sameName, records.open] })
      expect(await changes.find(expected.open.head.branch)).toEqual(expected.open)
    })

    it('answers null where only a fork has a branch of the name', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.find(expected.fork.head.branch)).toBeNull()
    })

    it('answers null for a branch whose change request is closed', async () => {
      const closed = host.onBranch(records.closed, 'given-up')
      const { changes } = await standInFor(host, { records: [closed] })
      expect(await changes.find('given-up')).toBeNull()
    })

    it('reads page after page of a server that does not filter', async () => {
      const others = ['one', 'two', 'three'].map((branch) => host.onBranch(records.open, branch))
      const { changes } = await standInFor(host, { records: [...others, records.open], pageLength: 1, ignoresBranch: true })
      expect(await changes.find(expected.open.head.branch)).toEqual(expected.open)
    })

    it('answers the one to a base, and the one opened last without it', async () => {
      const last = { ...host.ontoBase(records.open, 'next'), [host.numberKey]: 99_999 }
      const { changes } = await standInFor(host, { records: [last, records.open] })
      const { branch } = expected.open.head
      const found = {
        onto: await changes.find(branch, expected.open.base.branch),
        any: await changes.find(branch),
        none: await changes.find(branch, 'old'),
      }
      expect({ onto: found.onto?.id, any: found.any?.id, none: found.none }).toEqual({ onto: expected.open.id, any: '99999', none: null })
    })

    it('checks the base of what a server that does not filter answers', async () => {
      const { changes } = await standInFor(host, { records: [host.ontoBase(records.open, 'next')], ignoresBranch: true })
      expect(await changes.find(expected.open.head.branch, expected.open.base.branch)).toBeNull()
    })

    it('finds one by the name a renamed repository had before', async () => {
      const { changes } = await standInFor(host, { isRenamed: true })
      expect(await changes.find(expected.open.head.branch)).toEqual(expected.open)
    })

    it('sends a name with characters of an address as one value', async () => {
      const branch = 'feature/a&state=closed#1,2'
      const { changes } = await standInFor(host, { records: [host.onBranch(records.open, branch)] })
      expect((await changes.find(branch))?.head.branch).toBe(branch)
    })

    it('rejects where the repository itself is not there for the token', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 404, body: { message: 'Not Found' } }) })
      await expect(changes.find('feature')).rejects.toMatchObject({ kind: 'refused', detail: '404' })
    })
  })

  describe(`change requests on ${host.name}: get`, () => {
    for (const state of ['open', 'fork', 'merged', 'closed'] as const) {
      it(`reads the recorded one that is ${state}`, async () => {
        const { changes } = await standInFor(host)
        expect(await changes.get(expected[state].id)).toEqual(expected[state])
      })
    }

    it('answers null for a number the host does not know', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.get('99999999')).toBeNull()
    })

    it('rejects where it is the repository that is not there', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 404 }) })
      await expect(changes.get('1')).rejects.toMatchObject({ kind: 'refused', detail: '404' })
    })

    it('asks for the repository again after a failure', async () => {
      let failures = 1
      const { changes } = await standInFor(host, {
        instead: ({ urlPath }) => (urlPath === base && failures-- > 0 ? { status: 503 } : undefined),
      })
      await changes.forCommit(host.mergeCommit).catch(() => null)
      expect(await changes.forCommit(host.mergeCommit)).toEqual(expected.merged)
    })

    it('asks for the repository once where it was answered', async () => {
      const { changes, received } = await standInFor(host)
      await Promise.all([changes.forCommit(host.mergeCommit), changes.forCommit(UNKNOWN_COMMIT)])
      await changes.forCommit(host.mergeCommit)
      expect(received.filter(({ urlPath }) => urlPath === base)).toHaveLength(1)
    })

    it('asks nothing for an id that is no number', async () => {
      const { changes, received } = await standInFor(host)
      const answers = [await changes.get('..'), await changes.get('1/../2'), await changes.get('')]
      expect({ answers, received }).toEqual({ answers: [null, null, null], received: [] })
    })
  })

  describe(`change requests on ${host.name}: forCommit`, () => {
    it('answers the one whose merge made the commit', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.forCommit(host.mergeCommit)).toEqual(expected.merged)
    })

    it('reads an id in capitals as the same commit', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.forCommit(host.mergeCommit.toUpperCase())).toEqual(expected.merged)
    })

    it('answers null for a commit the host does not hold', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.forCommit(UNKNOWN_COMMIT)).toBeNull()
    })

    for (const state of ['open', 'merged'] as const) {
      it(`answers null for a commit that is only part of one that is ${state}`, async () => {
        const answer = host.commitAnswer([records[state]])
        const { changes } = await standInFor(host, { instead: ({ urlPath }) => (urlPath === base ? undefined : answer) })
        expect(await changes.forCommit(expected[state].head.commit)).toBeNull()
      })
    }

    it('answers null for a commit that came to a fork from the repository it is a fork of', async () => {
      const { changes } = await standInFor(host, {
        instead: ({ urlPath }) => (urlPath === base ? { status: 200, body: { ...host.repository, id: 4 } } : undefined),
      })
      expect(await changes.forCommit(host.mergeCommit)).toBeNull()
    })

    it('refuses a name in the place of an id, unasked', async () => {
      const { changes, received } = await standInFor(host)
      const error = await changes.forCommit('main').catch((reason: unknown) => reason)
      expect({ error, received }).toEqual({ error: expect.objectContaining({ kind: 'refused', detail: 'commit-id' }), received: [] })
    })
  })

  describe(`change requests on ${host.name}: open`, () => {
    const request = { headBranch: 'feature/login', baseBranch: 'main', title: 'Add a login page', body: 'It *works*.' }

    it('answers the one it opened', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.open(request)).toMatchObject({
        title: request.title,
        state: 'open',
        head: { branch: 'feature/login', fork: false },
      })
    })

    it("sends the branches, the title and the body under the host's names", async () => {
      const { changes, received } = await standInFor(host)
      await changes.open(request)
      const { opening } = host
      const body = {
        [opening.headBranch]: 'feature/login',
        [opening.baseBranch]: 'main',
        [opening.title]: 'Add a login page',
        [opening.body]: 'It *works*.',
      }
      expect(received).toEqual([expect.objectContaining({ method: 'POST', urlPath: `${base}${requests}`, body })])
    })

    it('leaves one that find answers', async () => {
      const { changes } = await standInFor(host)
      const { id } = await changes.open(request)
      expect((await changes.find('feature/login'))?.id).toBe(id)
    })

    it("rejects a second one for the same head with the host's own words", async () => {
      const { changes } = await standInFor(host)
      await expect(
        changes.open({ ...request, headBranch: expected.open.head.branch, baseBranch: expected.open.base.branch })
      ).rejects.toMatchObject({
        kind: 'refused',
        detail: `${host.duplicate.status}`,
        message: expect.stringContaining(`: ${host.duplicate.said}`),
      })
    })

    for (const side of ['headBranch', 'baseBranch'] as const) {
      it(`refuses a ${side} that names another repository's, unasked`, async () => {
        const { changes, received } = await standInFor(host)
        const error = await changes.open({ ...request, [side]: 'mallory:feature' }).catch((reason: unknown) => reason)
        expect({ error, received }).toEqual({ error: expect.objectContaining({ kind: 'refused', detail: 'branch-name' }), received: [] })
      })
    }
  })

  describe(`change requests on ${host.name}: failures`, () => {
    const failures: readonly (readonly [number, string])[] = [
      [401, 'refused'],
      [403, 'refused'],
      [429, 'limited'],
      [500, 'unavailable'],
      [502, 'unavailable'],
    ]
    for (const [status, kind] of failures) {
      it(`rejects ${kind} for ${status}`, async () => {
        const { changes } = await standInFor(host, { instead: () => ({ status, body: { message: 'No.' } }) })
        await expect(changes.get('1')).rejects.toMatchObject({ kind, detail: `${status}`, retryAfterMs: null })
      })
    }

    it('rejects limited with the wait the host asks for', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 429, headers: { 'retry-after': '30' } }) })
      await expect(changes.find('feature')).rejects.toMatchObject({ kind: 'limited', retryAfterMs: 30_000 })
    })

    it('rejects unavailable where nothing answers', async () => {
      const { value } = host.factory({ ...environmentAt(host, 'http://127.0.0.1:9'), fetch: () => Promise.reject(new Error(TOKEN)) })
      await expect(value?.get('1')).rejects.toMatchObject({
        kind: 'unavailable',
        detail: 'no-answer',
        message: expect.not.stringContaining(TOKEN),
      })
    })

    it('rejects unavailable for a page in the place of JSON', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 200, body: '<html>Sign in</html>' }) })
      await expect(changes.get('1')).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })

    it('rejects unavailable for a record without what the contract needs', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 200, body: { [host.numberKey]: 1 } }) })
      await expect(changes.get('1')).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })

    it('cuts the token out of what a host echoes', async () => {
      const { changes } = await standInFor(host, { instead: () => ({ status: 403, body: { message: `No access for ${TOKEN}` } }) })
      await expect(changes.get('1')).rejects.toMatchObject({ message: expect.stringMatching(/: No access for \[token\]$/) })
    })
  })

  describe(`change requests on ${host.name}: where the token goes`, () => {
    it("sends it in the host's header", async () => {
      const { changes, received } = await standInFor(host)
      await changes.get(expected.open.id)
      expect(received.map(({ authorization }) => authorization)).toEqual([host.authorization(TOKEN)])
    })

    it('never follows a redirect to another origin', async () => {
      const elsewhere = await serveLoopback(() => ({ status: 200, body: records.open }))
      const { changes } = await standInFor(host, { instead: () => ({ status: 302, headers: { location: `${elsewhere.origin}/` } }) })
      const error = await changes.get('1').catch((reason: unknown) => reason)
      expect({ error, received: elsewhere.received }).toEqual({
        error: expect.objectContaining({ kind: 'refused', detail: '302' }),
        received: [],
      })
    })

    it('never asks the address a next page is said to be at', async () => {
      const elsewhere = await serveLoopback(() => ({ status: 200, body: [records.open] }))
      const pages: Record<string, readonly HostRecord[]> = { '1': [records.fork], '2': [records.open] }
      const { changes } = await standInFor(host, {
        instead: ({ query, urlPath }) =>
          urlPath === base
            ? undefined
            : {
                status: 200,
                headers: query['page'] === '1' ? { link: `<${elsewhere.origin}/>; rel="next"` } : { link: '' },
                body: pages[query['page'] as string],
              },
      })
      const found = await changes.find(expected.open.head.branch)
      expect({ found, received: elsewhere.received }).toEqual({ found: expected.open, received: [] })
    })
  })

  describe(`change requests on ${host.name}: absent`, () => {
    const environment = environmentAt(host, 'https://git.example.com')

    it('is there with a repository and a token, and asks nothing yet', () => {
      expect(host.factory(environment).reason).toBeNull()
    })

    it('is absent without a token', () => {
      expect(host.factory({ ...environment, token: null })).toEqual({
        value: null,
        reason: expect.stringContaining('There is no token for https://git.example.com'),
      })
    })

    it('is absent without a repository', () => {
      expect(host.factory({ ...environment, repository: null }).value).toBeNull()
    })

    it('is absent for a repository on another kind of host', () => {
      const other = HOSTS.find(({ kind }) => kind !== host.kind) as (typeof HOSTS)[number]
      expect(host.factory(environmentAt(other, 'https://git.example.com')).value).toBeNull()
    })
  })
}
