import type { JsonValue } from '@hyperfrontend/server'
import type { OwnedForge } from '../__test-utils__/owner'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { saidBy } from '../__test-utils__/pages'
import { startForge } from '../__test-utils__/service'
import { profileIdOf } from '../registry/profiles'
import { LISTING_PAGE } from './listing'

const SHARED = '<h2 class="label">Shared with you</h2>'

describe('the pages of repositories', () => {
  const temp = useTempDir({ scope: 'all' })
  let owned: OwnedForge
  let alice = ''

  /**
   * Asks for a page.
   *
   * @param path - The path and query.
   * @param cookie - A session's cookie, or none for nobody.
   * @returns The page's HTML.
   */
  const page = async (path: string, cookie?: string): Promise<string> =>
    (await owned.forge.send('GET', path, cookie === undefined ? {} : { Cookie: cookie })).body

  /**
   * Reads the repositories a page lists under "Repositories", without those under "Shared with you".
   *
   * @param html - The page's HTML.
   * @returns Their paths, in the page's order.
   */
  const listed = (html: string): string[] =>
    [...(html.split('<h2 class="label">Repositories</h2>')[1] ?? '').matchAll(/<a class="name" href="[^"]*">([^<]*)<\/a>/g)].map(
      (match) => match[1] as string
    )

  before(async () => {
    owned = await startOwned({
      dataDir: temp.path,
      settings: { ...OWNED, namespaces: ['acme', 'beta'], site: { name: 'Spec Forge', intro: 'Code & "more" of <ours>' } },
    })
    alice = await owned.person('alice')
    await owned.api('PUT', '/repositories/acme/open', owned.owner, {
      visibility: 'public',
      defaultBranch: 'main',
      description: 'Open <widgets>',
    })
    await owned.api('PUT', '/repositories/acme/closed', owned.owner, { visibility: 'private', defaultBranch: 'main' })
    await owned.api('PUT', '/repositories/beta/open', owned.owner, { visibility: 'public', defaultBranch: 'main' })
    await owned.api('PUT', '/repositories/beta/shared', owned.owner, { visibility: 'private', defaultBranch: 'main' })
    await owned.api('PUT', `/repositories/beta/shared/collaborators/${profileIdOf('https://one.test', 'alice')}`, owned.owner, {
      access: 'read',
    })
    // how: a page of the store is filled with records written to it directly, private ones that sort before every other, since nothing is read of them but their record
    const { metadata } = owned.forge.stores
    const closed = (await metadata.get('forge', 'repositories', 'acme/closed'))?.value as Readonly<Record<string, JsonValue>>
    for (let index = 0; index < LISTING_PAGE; index++) {
      const name = `bulk-${`${index}`.padStart(3, '0')}`
      await metadata.put('forge', 'repositories', `acme/${name}`, { ...closed, name, id: `${index}`.padStart(32, '0') }, null)
    }
  })

  after(async () => {
    await owned.forge.stop()
  })

  it('reads one page of the store, in which nobody is shown no private repository', async () => {
    expect(listed(await page('/'))).toEqual([])
  })

  it('says a page shows no repository', async () => {
    expect(saidBy(await page('/'))).toContain('<p class="note">No repository to show here.</p>')
  })

  it('links the next page by the last path the store read', async () => {
    expect(saidBy(await page('/'))).toContain('<nav class="pages"><a class="btn" href="?after=acme%2Fbulk-199">More</a></nav>')
  })

  it('shows an owner every repository of the page', async () => {
    expect(listed(await page('/', owned.owner))).toHaveLength(LISTING_PAGE)
  })

  it('shows nobody the public repositories of the page after', async () => {
    expect(listed(await page('/?after=acme%2Fbulk-199'))).toEqual(['acme/open', 'beta/open'])
  })

  it('links no next page from the last', async () => {
    expect(await page('/?after=acme%2Fbulk-199')).not.toContain('class="pages"')
  })

  it('shows a repository by its path and its description', async () => {
    expect(saidBy(await page('/?after=acme%2Fbulk-199'))).toContain(
      '<li class="row big"><div class="text"><a class="name" href="/acme/open">acme/open</a><span class="say">Open &lt;widgets&gt;</span></div></li>'
    )
  })

  it('marks a repository that is not for everyone', async () => {
    expect(saidBy(await page('/beta', owned.owner))).toContain(
      '<a class="name" href="/beta/shared">beta/shared</a></div><span class="meta"><span class="chip notice">Private</span></span></li>'
    )
  })

  it('shows a person the private repositories they collaborate on', async () => {
    expect(listed(await page('/?after=acme%2Fbulk-199', alice))).toEqual(['acme/open', 'beta/open', 'beta/shared'])
  })

  it('shows a person what they collaborate on first, on every page, with what they may do there', async () => {
    expect(saidBy(await page('/', alice))).toContain(
      `${SHARED}<ul class="rows"><li class="row big"><div class="text"><a class="name" href="/beta/shared">beta/shared</a></div><span class="meta"><span class="chip notice">Private</span><span class="chip">You may read</span></span></li></ul>`
    )
  })

  it('shows nobody anything as shared with them', async () => {
    expect(await page('/?after=acme%2Fbulk-199')).not.toContain(SHARED)
  })

  it("names the home page by the instance's name alone", async () => {
    expect(await page('/')).toContain('<title>Spec Forge</title>')
  })

  it("heads the home page with the instance's name", async () => {
    expect(saidBy(await page('/'))).toContain('<h1 class="vh">Spec Forge</h1>')
  })

  it("shows the instance's introduction on the home page", async () => {
    expect(saidBy(await page('/'))).toContain('<p class="lede intro">Code &amp; &quot;more&quot; of &lt;ours&gt;</p>')
  })

  it("tells a search engine the instance's introduction", async () => {
    expect(await page('/')).toContain('<meta name="description" content="Code &amp; &quot;more&quot; of &lt;ours&gt;">')
  })

  it("shows the instance's introduction on no page of a namespace", async () => {
    expect(await page('/beta')).not.toContain('class="lede intro"')
  })

  it('heads the page of a namespace with its name', async () => {
    expect(saidBy(await page('/beta'))).toContain('<h1 class="vh">beta</h1>')
  })

  it('shows the repositories of one namespace', async () => {
    expect(listed(await page('/beta', owned.owner))).toEqual(['beta/open', 'beta/shared'])
  })

  it('shows nobody the public repositories of a namespace', async () => {
    expect(listed(await page('/beta'))).toEqual(['beta/open'])
  })

  it('names the namespace in its title', async () => {
    expect(await page('/beta')).toContain('<title>beta · Spec Forge</title>')
  })

  it('reads a namespace from the path after', async () => {
    expect(listed(await page('/beta?after=beta%2Fopen', owned.owner))).toEqual(['beta/shared'])
  })

  it('shows a person what they collaborate on in the namespace', async () => {
    expect(await page('/beta', alice)).toContain(SHARED)
  })

  it('shows a person nothing as shared with them in a namespace they collaborate on nothing in', async () => {
    expect(await page('/acme', alice)).not.toContain(SHARED)
  })

  it.each([
    ['a text without a slash', '/?after=nope'],
    ['no text', '/?after='],
    ['a namespace the settings do not list', '/?after=gone%2Fopen'],
    ['a name no repository can have', '/?after=acme%2FNot_A_Name'],
    ['a path of another namespace', '/beta?after=acme%2Fopen'],
  ])('refuses a page after %s', async (_name, path) => {
    expect((await owned.forge.send('GET', path)).status).toBe(400)
  })

  it('answers a namespace the settings do not list as an unknown path', async () => {
    expect((await owned.forge.send('GET', '/gone')).status).toBe(404)
  })

  it('answers the head of a page of repositories without a body', async () => {
    const answer = await owned.forge.send('HEAD', '/beta')
    expect([answer.status, answer.body]).toEqual([200, ''])
  })
})

describe('the pages of repositories of an instance that says nothing of itself', () => {
  const temp = useTempDir()

  it('introduces nothing, on the page and to a search engine', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const { body } = await forge.send('GET', '/')
    await forge.stop()
    expect([body.includes('class="lede intro"'), body.includes('<meta name="description"')]).toEqual([false, false])
  })
})
