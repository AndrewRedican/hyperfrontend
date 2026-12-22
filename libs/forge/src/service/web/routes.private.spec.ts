import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'

// note: Everything a repository answers a reader with, as what follows its path; `{first}` stands for the one commit the private repository holds.
const READS = [
  ['its own page', ''],
  ['its own page by its clone address', '.git'],
  ['a directory', '/tree/main'],
  ['a file', '/blob/main/README.md'],
  ["a file's bytes", '/raw/main/README.md'],
  ['the rows of a directory unfolded', '/fold/{first}'],
  ['the first lines of a file', '/peek/{first}/README.md'],
  ['its changes', '/changes/main'],
  ['its changes of one class', '/changes/main?class=feat'],
  ['its commits', '/commits/main'],
  ['a commit', '/commit/{first}'],
  ['a comparison', '/compare/main...main'],
  ['its branches', '/branches'],
  ['its tags', '/tags'],
] as const

// note: What a repository a reader may read refuses as a bad request, which says the repository is there.
const REFUSED = [
  ['a page of its changes no history has', '/changes/main?page=0'],
  ['its changes of a class no convention writes', '/changes/main?class=Not%20A%20Class'],
  ['a page of its commits no history has', '/commits/main?page=0'],
  ['the rows of a directory at a revision no address holds', '/fold/{first}?at=%2F%2Felsewhere.example'],
] as const

/** What an answer says, as a reader could tell two answers apart. */
interface Said {
  /** The status. */
  readonly status: number
  /** Every header but the date, a line each. */
  readonly headers: readonly string[]
  /** The body. */
  readonly body: string
  /** Whether the body names the private repository. */
  readonly named: boolean
}

describe('a private repository', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let alice = ''

  /**
   * Asks for something of a repository and keeps everything the answer says, but when it was sent.
   *
   * @param name - The repository's name in the namespace.
   * @param rest - What follows the repository's path.
   * @param cookie - A session's cookie, or none for nobody.
   * @param method - The HTTP method; `GET` when omitted.
   * @returns The status, every header but the date, the body, and whether the body names the private repository.
   */
  const said = async (name: string, rest: string, cookie?: string, method = 'GET'): Promise<Said> => {
    const answer = await pages.forge.send(
      method,
      `/acme/${name}${rest.replace('{first}', pages.history.first)}`,
      cookie === undefined ? {} : { Cookie: cookie }
    )
    const headers: string[] = []
    answer.headers.forEach((value, header) => headers.push(`${header}: ${value}`))
    return {
      status: answer.status,
      headers: headers.filter((line) => !line.startsWith('date: ')),
      body: answer.body,
      named: answer.body.includes('private'),
    }
  }

  before(async () => {
    pages = await startPages(temp.path)
    alice = await pages.person('alice')
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each(READS)('answers its owner %s', async (_name, rest) => {
    expect((await said('private', rest, pages.owner)).status).toBe(200)
  })

  it.each(REFUSED)('refuses its owner %s as a bad request', async (_name, rest) => {
    expect((await said('private', rest, pages.owner)).status).toBe(400)
  })

  it.each([...READS, ...REFUSED])('answers nobody %s as it answers that of a repository that does not exist', async (_name, rest) => {
    expect(await said('private', rest)).toEqual(await said('gone', rest))
  })

  it.each([...READS, ...REFUSED])(
    'answers a person it is not shared with %s as it answers that of a repository that does not exist',
    async (_name, rest) => {
      expect(await said('private', rest, alice)).toEqual(await said('gone', rest, alice))
    }
  )

  it.each(READS)('answers nobody the head of %s as it answers that of a repository that does not exist', async (_name, rest) => {
    expect(await said('private', rest, undefined, 'HEAD')).toEqual(await said('gone', rest, undefined, 'HEAD'))
  })

  it.each(READS)('answers nobody %s as an unknown path that names nothing', async (_name, rest) => {
    expect(await said('private', rest)).toMatchObject({ status: 404, named: false })
  })

  it.each(READS)('answers a person it is not shared with %s as an unknown path that names nothing', async (_name, rest) => {
    expect(await said('private', rest, alice)).toMatchObject({ status: 404, named: false })
  })

  it('is listed to nobody on no page of repositories', async () => {
    const listed = await Promise.all(
      ['/', '/acme'].map(async (path) => (await pages.forge.send('GET', path)).body.includes('acme/private'))
    )
    expect(listed).toEqual([false, false])
  })

  it('is listed to a person it is not shared with on no page of repositories', async () => {
    const listed = await Promise.all(
      ['/', '/acme', '/-/profile'].map(async (path) =>
        (await pages.forge.send('GET', path, { Cookie: alice })).body.includes('acme/private')
      )
    )
    expect(listed).toEqual([false, false, false])
  })

  it('is listed to its owner', async () => {
    expect((await pages.forge.send('GET', '/acme', { Cookie: pages.owner })).body).toContain('href="/acme/private"')
  })
})
