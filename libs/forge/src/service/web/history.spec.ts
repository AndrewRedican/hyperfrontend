import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'

const NAV = '<nav class="stances" aria-label="History">'

/**
 * Reads the first lines of the commits a page lists, in the order it lists them.
 *
 * @param said - What a page of commits or a comparison says.
 * @returns The first line of each commit.
 */
function subjects(said: string): readonly string[] {
  return [...said.matchAll(/<a class="name" href="\/acme\/public\/commit\/[0-9a-f]{40}"><span>([^<]*)<\/span><\/a>/g)].map(
    (row) => row[1] as string
  )
}

/**
 * Reads the names of the branches or the tags a page lists, in the order it lists them.
 *
 * @param said - What the page of branches or of tags says.
 * @returns The name of each row.
 */
function names(said: string): readonly string[] {
  return [...said.matchAll(/<li class="row"><a class="name" href="[^"]*"><span>([^<]*)<\/span><\/a>/g)].map((row) => row[1] as string)
}

describe("the pages of a repository's history", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a page as nobody.
   *
   * @param path - What follows the repository's path.
   * @returns The whole document.
   */
  const page = async (path: string): Promise<string> => (await pages.forge.send('GET', `/acme/public/${path}`)).body

  /**
   * Asks for a page as nobody and reads what it says.
   *
   * @param path - What follows the repository's path.
   * @returns What is inside its `main` element, without the drawings.
   */
  const said = async (path: string): Promise<string> => saidBy(await page(path))

  /**
   * Asks for a page as nobody and keeps its status alone.
   *
   * @param path - What follows the repository's path.
   * @returns What the instance answered with, as a number.
   */
  const status = async (path: string): Promise<number> => (await pages.forge.send('GET', `/acme/public/${path}`)).status

  before(async () => {
    pages = await startPages(temp.path, { big: true, long: true, versions: true })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('lists the commits of a revision, newest first', async () => {
    expect(subjects(await said('commits/main'))).toEqual(['change the guide', 'add the docs', 'first'])
  })

  it.each([
    ['HEAD', 'HEAD', 3],
    ['a branch whose name holds a slash', 'feature/pages', 3],
    ['an annotated tag', 'v1.0.0', 2],
    ['a plain tag', 'light', 2],
  ])('lists the commits of %s', async (_name, revision, commits) => {
    expect(subjects(await said(`commits/${revision}`))).toHaveLength(commits)
  })

  it('lists the commits of a commit id', async () => {
    expect(subjects(await said(`commits/${pages.history.docs}`))).toEqual(['add the docs', 'first'])
  })

  it('names the revision above its commits', async () => {
    expect(await said('commits/feature/pages')).toContain('<h2>Commits of <code>feature/pages</code></h2>')
  })

  it('names the revision and the repository in the title of its commits', async () => {
    expect(await page('commits/main')).toContain('<title>Commits of main · acme/public · Spec Forge</title>')
  })

  it('leads from the commits of a revision to its changes, the branches and the tags', async () => {
    expect(await said('commits/feature/pages')).toContain(
      `${NAV}<a href="/acme/public/changes/feature/pages">Changes</a><a href="/acme/public/commits/feature/pages" aria-current="page">Commits</a><a href="/acme/public/branches">Branches</a><a href="/acme/public/tags">Tags</a></nav>`
    )
  })

  it('links each commit of the list to its page', async () => {
    expect(await said('commits/main')).toContain(
      `<a class="name" href="/acme/public/commit/${pages.history.main}"><span>change the guide</span></a>`
    )
  })

  it('names the author of a commit', async () => {
    expect(await said('commits/main')).toContain('<span class="who"><span>Spec</span></span>')
  })

  it.each([
    ['the commits', 'commits/main'],
    ['the changes', 'changes/main'],
    ['a comparison', 'compare/v1.0.0...main'],
  ])('shows no email of an author on %s', async (_name, path) => {
    expect(await page(path)).not.toContain('spec@example.com')
  })

  it('shows fifty commits a page', async () => {
    expect(subjects(await said('commits/long'))).toHaveLength(50)
  })

  it('links the page of older commits from the first page alone', async () => {
    expect(await said('commits/long')).toContain('<nav class="pages"><a class="btn" href="?page=2">Older</a></nav>')
  })

  it('starts the second page where the first ended', async () => {
    expect(subjects(await said('commits/long?page=2'))[0]).toBe('feat: commit 201 of a long branch')
  })

  it('links the pages of newer and of older commits from a page between', async () => {
    expect(await said('commits/long?page=2')).toContain(
      '<nav class="pages"><a class="btn" href="?page=1">Newer</a><a class="btn" href="?page=3">Older</a></nav>'
    )
  })

  it('shows the commits left on the last page', async () => {
    expect(subjects(await said('commits/long?page=6'))).toEqual(['feat: commit 1 of a long branch', 'add the docs', 'first'])
  })

  it('links the page of newer commits from the last page alone', async () => {
    expect(await said('commits/long?page=6')).toContain('<nav class="pages"><a class="btn" href="?page=5">Newer</a></nav>')
  })

  it('says a page past the last one has no commits, and leads back', async () => {
    expect(await said('commits/long?page=7')).toContain(
      '<p class="note">No commits to show.</p>\n<nav class="pages"><a class="btn" href="?page=6">Newer</a></nav>'
    )
  })

  it('answers the last page it serves', async () => {
    expect(await status('commits/main?page=200')).toBe(200)
  })

  it.each(['0', '201', '1000', '1e1', '', '02', '-1', '1.5', 'two'])('refuses the page number "%s" of commits', async (asked) => {
    expect(await status(`commits/main?page=${asked}`)).toBe(400)
  })

  it.each([
    ['commits with a path after the revision', 'commits/main/docs'],
    ['commits of a revision the repository does not hold', 'commits/gone'],
    ['commits of a tag that names no commit', 'commits/not-a-commit'],
    ['a commit by an abbreviated id', 'commit/4f2a9c1'],
    ['a commit by an id written in capitals', `commit/${'A'.repeat(40)}`],
    ['a commit the repository does not hold', `commit/${'0'.repeat(39)}1`],
    ['a comparison written with two dots', 'compare/v1.0.0..main'],
    ['a comparison without its dots', 'compare/main'],
    ['a comparison from a revision the repository does not hold', 'compare/gone...main'],
    ['a comparison to a revision the repository does not hold', 'compare/main...gone'],
    ['a comparison without its first side', 'compare/...main'],
    ['a comparison without its second side', 'compare/main...'],
    ['a comparison to a tag that names no commit', 'compare/main...not-a-commit'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect(await status(path)).toBe(404)
  })

  it.each([
    ['a tag object', 'tag'],
    ['a file', 'blob'],
  ] as const)('answers the id of %s asked for as a commit as an unknown path', async (_name, object) => {
    expect(await status(`commit/${pages.history[object]}`)).toBe(404)
  })

  it('names a commit by the start of its id in the title of its page', async () => {
    expect(await page(`commit/${pages.history.main}`)).toContain(
      `<title>Commit ${pages.history.main.slice(0, 10)} · acme/public · Spec Forge</title>`
    )
  })

  it('shows a commit by its first line and its whole id', async () => {
    const commit = await said(`commit/${pages.history.main}`)
    expect([commit.includes('change the guide</h2>'), commit.includes(`<code class="id">${pages.history.main}</code>`)]).toEqual([
      true,
      true,
    ])
  })

  it('leads from a commit to its parent and to its files', async () => {
    expect(await said(`commit/${pages.history.main}`)).toContain(
      `<li class="fact">Parent <a href="/acme/public/commit/${pages.history.docs}"><code class="id">${pages.history.docs.slice(0, 10)}</code></a></li><li class="fact"><a href="/acme/public/tree/${pages.history.main}">Files at this commit</a></li>`
    )
  })

  it('shows the diff of a commit against its first parent', async () => {
    expect(await said(`commit/${pages.history.main}`)).toContain(
      '<span class="del">-third line</span><span class="add">+third line, changed</span>'
    )
  })

  it('shows the diff of a commit without a parent against nothing', async () => {
    expect(await said(`commit/${pages.history.first}`)).toContain('<span class="add">+Widgets</span>')
  })

  it('names no parent of a commit without one', async () => {
    expect(await said(`commit/${pages.history.first}`)).not.toContain('Parent')
  })

  it('shows no email on a commit', async () => {
    expect(await page(`commit/${pages.history.main}`)).not.toContain('spec@example.com')
  })

  it('marks no page of the history as the one a commit is on, and leads to those of the trunk', async () => {
    expect(await said(`commit/${pages.history.feature}`)).toContain(
      `${NAV}<a href="/acme/public/changes/main">Changes</a><a href="/acme/public/commits/main">Commits</a><a href="/acme/public/branches">Branches</a><a href="/acme/public/tags">Tags</a></nav>`
    )
  })

  it('names the two sides above a comparison', async () => {
    expect(await said('compare/v1.0.0...feature/pages')).toContain('<h2><code>v1.0.0</code> to <code>feature/pages</code></h2>')
  })

  it('names the two sides in the title of a comparison', async () => {
    expect(await page('compare/v1.0.0...main')).toContain('<title>v1.0.0...main · acme/public · Spec Forge</title>')
  })

  it('lists the commits one side of a comparison has and the other has not', async () => {
    expect(subjects(await said('compare/v1.0.0...main'))).toEqual(['change the guide'])
  })

  it('shows the diff of a comparison from the common ancestor', async () => {
    expect(await said('compare/feature/pages...main')).toContain(
      '<span class="del">-third line</span><span class="add">+third line, changed</span>'
    )
  })

  it('compares a commit id against HEAD', async () => {
    expect(await said(`compare/${pages.history.docs}...HEAD`)).toContain(`<h2><code>${pages.history.docs}</code> to <code>HEAD</code></h2>`)
  })

  it('says a revision compared with itself has no commit and no change', async () => {
    const compared = await said('compare/main...main')
    expect([compared.includes('<h3 class="label">0 commits</h3>'), compared.includes('<p class="note">Nothing changed.</p>')]).toEqual([
      true,
      true,
    ])
  })

  it('says unrelated histories have no diff, and lists the commits', async () => {
    const compared = await said('compare/main...import')
    expect([subjects(compared), compared.includes('These histories share no commit, so there is no diff.')]).toEqual([
      ['an unrelated history'],
      true,
    ])
  })

  it('lists the 250 newest commits of a comparison of more', async () => {
    expect(subjects(await said('compare/main...long'))).toHaveLength(250)
  })

  it('says a comparison of more than 250 commits has more than it lists', async () => {
    expect(await said('compare/main...long')).toContain('<h3 class="label">250+ commits</h3>')
  })

  it('counts the commits of a comparison of exactly as many as it lists', async () => {
    const oldest = /commit\/([0-9a-f]{40})"><span>feat: commit 1 of a long branch</.exec(await said('commits/long?page=6'))?.[1] ?? 'none'
    expect(await said(`compare/${oldest}...long`)).toContain('<h3 class="label">250 commits</h3>')
  })

  it('lists the trunk first and then the branches newest first, by name where two are as new', async () => {
    expect(names(await said('branches'))).toEqual(['main', 'big', 'feature/pages', 'long', 'import'])
  })

  it('names the page of branches in its title', async () => {
    expect(await page('branches')).toContain('<title>Branches · acme/public · Spec Forge</title>')
  })

  it('marks the page of branches as the one shown, and leads to the history of the trunk', async () => {
    expect(await said('branches')).toContain(
      `${NAV}<a href="/acme/public/changes/main">Changes</a><a href="/acme/public/commits/main">Commits</a><a href="/acme/public/branches" aria-current="page">Branches</a><a href="/acme/public/tags">Tags</a></nav>`
    )
  })

  it('links a branch whose name holds a slash to its files', async () => {
    expect(await said('branches')).toContain('<a class="name" href="/acme/public/tree/feature/pages"><span>feature/pages</span></a>')
  })

  it('lists the tags newest first where the instance brings no order of versions, one that names no commit last', async () => {
    expect(names(await said('tags'))).toEqual(['v1.9.0', 'v1.10.0', 'v1.0.0', 'light', 'not-a-commit'])
  })

  it('names the page of tags in its title', async () => {
    expect(await page('tags')).toContain('<title>Tags · acme/public · Spec Forge</title>')
  })

  it('marks the page of tags as the one shown', async () => {
    expect(await said('tags')).toContain('<a href="/acme/public/tags" aria-current="page">Tags</a></nav>')
  })
})

describe("the page of a repository's branches when the trunk is not the newest", () => {
  const temp = useTempDir()

  it('lists the trunk first all the same', async () => {
    const pages = await startPages(temp.path)
    await pages.api('PATCH', '/repositories/acme/public', pages.owner, { defaultBranch: 'import' })
    const said = saidBy((await pages.forge.send('GET', '/acme/public/branches')).body)
    await pages.forge.stop()
    expect(names(said)).toEqual(['import', 'feature/pages', 'main'])
  })
})

describe("the page of a repository's tags when there are more than it shows", () => {
  const temp = useTempDir({ scope: 'all' })
  let said = ''

  before(async () => {
    const pages = await startPages(temp.path)
    // how: the 1,001 tags are made by one call and pushed by another, each a name for the first commit
    const made = pages.client.local(
      ['update-ref', '--stdin'],
      pages.work,
      {},
      from({ length: 1001 }, (_, tag) => `create refs/tags/t-${`${tag}`.padStart(4, '0')} ${pages.history.first}\n`).join('')
    )
    const pushed = await pages.client.run(['push', '--quiet', pages.url('public'), 'refs/tags/t-*:refs/tags/t-*'], pages.token, pages.work)
    if (made.code !== 0 || pushed.code !== 0) throw createError(`the tags were not pushed:\n${made.stderr}\n${pushed.stderr}`)
    await pages.idle()
    said = saidBy((await pages.forge.send('GET', '/acme/public/tags')).body)
    await pages.forge.stop()
  })

  it('shows the thousand newest', () => {
    expect(names(said)).toHaveLength(1000)
  })

  it('says there are more', () => {
    expect(said).toContain('<p class="note">More than the 1,000 shown.</p>')
  })
})
