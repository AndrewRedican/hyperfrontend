import type { PagesForge } from '../__test-utils__/pages'
import type { ForgeChangeClass } from './conventions'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'

const NONE = '<p class="note">No changes to show.</p>'

const OLDER = '<nav class="pages"><a class="btn" href="?page=2">Older</a></nav>'

/**
 * Reads a commit's first line as the conventions of the specs do: a word, a colon and a space start a line that has a class.
 *
 * @param subject - The first line.
 * @returns The class, or `null` for a line that follows no convention.
 */
function classify(subject: string): ForgeChangeClass | null {
  const found = /^([a-z]+)(!?): /.exec(subject)
  return found === null ? null : { type: found[1] as string, breaking: found[2] === '!' }
}

/**
 * Orders two tags as the conventions of the specs do: `v` and three numbers is a version, ordered number by number.
 *
 * @param one - A tag's name.
 * @param other - Another tag's name.
 * @returns Negative when the first is the older, positive when it is the newer, 0 for equals; `null` when either is no version.
 */
function compareVersions(one: string, other: string): number | null {
  const [left, right] = [one, other].map((name) => /^v([0-9]+)\.([0-9]+)\.([0-9]+)$/.exec(name)?.slice(1).map(Number))
  if (left === undefined || right === undefined) return null
  return left.map((part, index) => part - (right[index] as number)).find((difference) => difference !== 0) ?? 0
}

/**
 * Reads the first lines of the changesets a page lists, in the order it lists them.
 *
 * @param said - What a page of changes says.
 * @returns The first line of each changeset.
 */
function subjects(said: string): readonly string[] {
  return [...said.matchAll(/<span class="subject">([^<]*)<\/span>/g)].map((row) => row[1] as string)
}

/**
 * Reads the classes a page of changes offers to filter by, and the one it marks as chosen.
 *
 * @param said - What a page of changes says.
 * @returns What each link of the filter reads, and what the marked one reads; `null` for none.
 */
function filter(said: string): Readonly<Record<string, unknown>> {
  const list = /<ul class="facts">(.*?)<\/ul>/.exec(said)?.[1] ?? ''
  return {
    offered: [...list.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((link) => `${link[2]} ${link[1]}`),
    chosen: /aria-current="true">([^<]*)<\/a>/.exec(list)?.[1] ?? null,
  }
}

/**
 * Reads the first lines of the changesets of a page whose rows hold a mark, in the order the page lists them.
 *
 * @param said - What a page of changes says.
 * @param mark - What a row holds: the list of its files, or the line that leads to its commit.
 * @returns The first line of each such changeset.
 */
function subjectsWith(said: string, mark: string): readonly string[] {
  return said
    .split('<li class="row">')
    .filter((row) => row.includes(mark))
    .flatMap((row) => subjects(row))
}

/**
 * Pushes the branch `cut`: the long branch, then a commit that adds the files of the wide one, then two commits that add a note each.
 * One read of its changesets holds the two notes whole and ends inside the files of the commit below them.
 *
 * @param pages - The instance, and the clone its history was pushed from.
 * @returns The id of the commit whose files end the read.
 */
async function pushCut(pages: PagesForge): Promise<string> {
  // why: every commit of the history is dated from its first one and never from the clock, and so are these
  const date = `@${pages.client.local(['show', '--no-patch', '--format=%ct', 'long'], pages.work).stdout.trim()} +0000`
  const git = (...args: string[]): string => {
    const outcome = pages.client.local(args, pages.work, { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date })
    if (outcome.code !== 0) throw createError(`git ${args.join(' ')} failed:\n${outcome.stderr}`)
    return outcome.stdout.trim()
  }
  // how: each commit is written from a tree the index holds, since no page reads a working tree
  git('read-tree', 'wide')
  const wide = git('commit-tree', 'wide^{tree}', '-p', 'long', '-m', 'add files of long names to a long branch')
  const tip = ['one', 'two'].reduce((parent, name) => {
    git('update-index', '--add', '--cacheinfo', `100644,${pages.history.blob},cut/${name}.md`)
    return git('commit-tree', git('write-tree'), '-p', parent, '-m', `add the note ${name}`)
  }, wide)
  git('update-ref', 'refs/heads/cut', tip)
  const pushed = await pages.client.run(['push', '--quiet', pages.url('public'), 'cut'], pages.token, pages.work)
  if (pushed.code !== 0) throw createError(`the push of the cut branch failed:\n${pushed.stderr}`)
  await pages.idle()
  return wide
}

describe("the changes of a repository's branch", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  // note: The commit of the branch `cut` whose files end one read of its changesets.
  let cut: string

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
    pages = await startPages(temp.path, { long: true, wide: true, versions: true })
    cut = await pushCut(pages)
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('lists the steps of a branch, newest first', async () => {
    expect(subjects(await said('changes/main'))).toEqual(['change the guide', 'add the docs', 'first'])
  })

  it.each([
    ['HEAD', 'HEAD', 3],
    ['a branch whose name holds a slash', 'feature/pages', 3],
    ['an annotated tag', 'v1.0.0', 2],
    ['a plain tag', 'light', 2],
  ])('lists the changes of %s', async (_name, revision, changes) => {
    expect(subjects(await said(`changes/${revision}`))).toHaveLength(changes)
  })

  it('lists the changes of a commit id', async () => {
    expect(subjects(await said(`changes/${pages.history.docs}`))).toEqual(['add the docs', 'first'])
  })

  it('names the revision above its changes', async () => {
    expect(await said('changes/feature/pages')).toContain('<h2>Changes of <code>feature/pages</code></h2>')
  })

  it('names the revision and the repository in the title of its changes', async () => {
    expect(await page('changes/main')).toContain('<title>Changes of main · acme/public · Spec Forge</title>')
  })

  it('leads from the changes of a revision to its commits, the branches and the tags', async () => {
    expect(await said('changes/feature/pages')).toContain(
      '<nav class="stances" aria-label="History"><a href="/acme/public/changes/feature/pages" aria-current="page">Changes</a><a href="/acme/public/commits/feature/pages">Commits</a><a href="/acme/public/branches">Branches</a><a href="/acme/public/tags">Tags</a></nav>'
    )
  })

  it('links each file a step touched as it was at that step', async () => {
    expect(await said('changes/main')).toContain(`<a href="/acme/public/blob/${pages.history.main}/docs/guide.md">docs/guide.md</a>`)
  })

  it('links each step to its commit', async () => {
    expect(await said('changes/main')).toContain(
      `<a href="/acme/public/commit/${pages.history.main}"><code class="id">${pages.history.main.slice(0, 10)}</code></a>`
    )
  })

  it('shows thirty changes a page', async () => {
    expect(subjects(await said('changes/long'))).toHaveLength(30)
  })

  it('links the page of older changes from the first page alone', async () => {
    expect(await said('changes/long')).toContain(OLDER)
  })

  it('starts the second page where the first ended', async () => {
    expect(subjects(await said('changes/long?page=2'))[0]).toBe('feat: commit 221 of a long branch')
  })

  it('links the pages of newer and of older changes from a page between', async () => {
    expect(await said('changes/long?page=2')).toContain(
      '<nav class="pages"><a class="btn" href="?page=1">Newer</a><a class="btn" href="?page=3">Older</a></nav>'
    )
  })

  it('shows the changes left on the last page', async () => {
    expect(subjects(await said('changes/long?page=9')).slice(-3)).toEqual(['feat: commit 1 of a long branch', 'add the docs', 'first'])
  })

  it('shows on the last page as many changes as are left', async () => {
    expect(subjects(await said('changes/long?page=9'))).toHaveLength(13)
  })

  it('links the page of newer changes from the last page alone', async () => {
    expect(await said('changes/long?page=9')).toContain('<nav class="pages"><a class="btn" href="?page=8">Newer</a></nav>')
  })

  it('says a page past the last one has no changes, and leads back', async () => {
    expect(await said('changes/long?page=10')).toContain(`${NONE}\n<nav class="pages"><a class="btn" href="?page=9">Newer</a></nav>`)
  })

  it('answers the last page it serves', async () => {
    expect(await status('changes/main?page=200')).toBe(200)
  })

  it.each(['0', '201', '1000', '1e1', '', '02', '-1', '1.5', 'two'])('refuses the page number "%s" of changes', async (asked) => {
    expect(await status(`changes/main?page=${asked}`)).toBe(400)
  })

  it.each([
    ['changes with a path after the revision', 'changes/main/docs'],
    ['changes of a revision the repository does not hold', 'changes/gone'],
    ['changes of a tag that names no commit', 'changes/not-a-commit'],
    ['changes of a repository without a commit', '../empty/changes/main'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect(await status(path)).toBe(404)
  })

  it('shows every changeset of a branch whose read was cut at its bound inside the first one', async () => {
    expect(subjects(await said('changes/wide'))).toEqual(['add files of long names', 'add the docs', 'first'])
  })

  it('lists the files of no changeset from the one a read was cut in', async () => {
    expect(subjectsWith(await said('changes/wide'), '<ul class="touched">')).toEqual([])
  })

  it('links no page of older changes from a page that was cut and shows every changeset of its branch', async () => {
    expect(await said('changes/wide')).not.toContain('<nav class="pages">')
  })

  it('shows as many changes on a page whose read was cut at its bound as on one whose read was whole', async () => {
    expect(subjects(await said('changes/cut'))).toHaveLength(30)
  })

  it('lists the files of the changesets read whole before the cut, and of those alone', async () => {
    expect(subjectsWith(await said('changes/cut'), '<ul class="touched">')).toEqual(['add the note two', 'add the note one'])
  })

  it('leads from the changeset a read was cut in, and from every one after it, to its own page', async () => {
    expect(subjectsWith(await said('changes/cut'), 'its own page</a>')).toEqual([
      'add files of long names to a long branch',
      ...subjects(await said('changes/long')).slice(0, 27),
    ])
  })

  it('says of the changeset a read was cut in that its files are on the page of its commit, which it links', async () => {
    expect(await said('changes/cut')).toContain(
      `<code class="id">${cut.slice(0, 10)}</code></a></span></summary><p class="note">The files of this change are on <a href="/acme/public/commit/${cut}">its own page</a>: a page of changes reads only so many.</p></details></li>`
    )
  })

  it('links the page of older changes from a page whose read was cut, as from one whose read was whole', async () => {
    expect(await said('changes/cut')).toContain(OLDER)
  })

  it('starts the page after one whose read was cut with the changeset after the last one it showed', async () => {
    expect({ last: subjects(await said('changes/cut')).slice(-1), next: subjects(await said('changes/cut?page=2')).slice(0, 1) }).toEqual({
      last: ['feat: commit 225 of a long branch'],
      next: ['commit 224 of a long branch'],
    })
  })

  it('offers no class to filter by on an instance that brings no convention', async () => {
    expect(filter(await said('changes/long'))).toEqual({ offered: [], chosen: null })
  })

  it('shows no change of a class on an instance that brings no convention, where no commit has one', async () => {
    expect(await said('changes/long?class=feat')).toContain(NONE)
  })

  it('keeps the class asked for in the link to the older page', async () => {
    expect(await said('changes/long?class=feat')).toContain(
      '<nav class="pages"><a class="btn" href="?class=feat&amp;page=2">Older</a></nav>'
    )
  })

  it.each(['Feat', 'a b', 'fix!', 'x'.repeat(25), '', 'fix,feat', 'été', '<b>'])(
    'refuses "%s" as a class, which none can be',
    async (asked) => {
      expect(await status(`changes/long?class=${encodeURIComponent(asked)}`)).toBe(400)
    }
  )

  it.each(['feat', 'x'.repeat(24), 'a-1', '0'])('takes "%s" as a class', async (asked) => {
    expect(await status(`changes/long?class=${asked}`)).toBe(200)
  })

  it('names the tag made last as the newest on the repository page', async () => {
    expect(saidBy((await pages.forge.send('GET', '/acme/public')).body)).toContain('title="The newest tag">v1.9.0</a>')
  })
})

describe("the changes of a repository's branch on an instance that brings its conventions", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a page as nobody and reads what it says.
   *
   * @param path - What follows the repository's path.
   * @returns What is inside its `main` element, without the drawings.
   */
  const said = async (path: string): Promise<string> => saidBy((await pages.forge.send('GET', `/acme/public${path}`)).body)

  before(async () => {
    pages = await startPages(temp.path, { long: true, versions: true }, { options: { conventions: { classify, compareVersions } } })
    // why: the repository's own page lists the latest changes of its trunk, and only the long branch has commits with a class
    await pages.api('PATCH', '/repositories/acme/public', pages.owner, { defaultBranch: 'long' })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('offers the classes of the changes of the page to filter by, and marks that it shows every one', async () => {
    expect(filter(await said('/changes/long'))).toEqual({
      offered: ['Every class ?', 'docs ?class=docs', 'feat ?class=feat', 'fix ?class=fix'],
      chosen: 'Every class',
    })
  })

  it('offers no class on a page none of whose changes has one', async () => {
    expect(filter(await said('/changes/main'))).toEqual({ offered: [], chosen: null })
  })

  it('shows every change of the page while no class is asked for, with a class or without', async () => {
    expect(subjects(await said('/changes/long')).slice(0, 4)).toEqual([
      'docs: commit 251 of a long branch',
      'fix: commit 250 of a long branch',
      'feat: commit 249 of a long branch',
      'commit 248 of a long branch',
    ])
  })

  it('shows the changes of the class asked for, of those of the page', async () => {
    expect(subjects(await said('/changes/long?class=feat'))).toEqual(
      [249, 245, 241, 237, 233, 229, 225].map((commit) => `feat: commit ${commit} of a long branch`)
    )
  })

  it('marks the class asked for as the one shown', async () => {
    expect(filter(await said('/changes/long?class=fix'))).toMatchObject({ chosen: 'fix' })
  })

  it('keeps the class asked for in the links to the newer and the older page', async () => {
    expect(await said('/changes/long?class=fix&page=2')).toContain(
      '<nav class="pages"><a class="btn" href="?class=fix&amp;page=1">Newer</a><a class="btn" href="?class=fix&amp;page=3">Older</a></nav>'
    )
  })

  it('shows the changes of the class on a later page from those of that page', async () => {
    expect(subjects(await said('/changes/long?class=docs&page=2'))[0]).toBe('docs: commit 219 of a long branch')
  })

  it('shows no change of a class no commit of the page has, and marks no class as shown', async () => {
    const changes = await said('/changes/long?class=chore')
    expect([changes.includes(NONE), filter(changes)]).toEqual([
      true,
      { offered: ['Every class ?', 'docs ?class=docs', 'feat ?class=feat', 'fix ?class=fix'], chosen: null },
    ])
  })

  it.each(['Feat', 'a b', 'fix!', '<b>'])('refuses "%s" as a class all the same', async (asked) => {
    expect((await pages.forge.send('GET', `/acme/public/changes/long?class=${encodeURIComponent(asked)}`)).status).toBe(400)
  })

  it.each([
    ['a change', '/changes/long', '<summary><span class="chip">docs</span><span class="subject">docs: commit 251 of a long branch</span>'],
    ['a commit in a list', '/commits/long', '<li class="row"><span class="chip">docs</span><a class="name"'],
    ['a commit of a comparison', '/compare/main...long', '<li class="row"><span class="chip">docs</span><a class="name"'],
    [
      'a change of the trunk read to follow it',
      '?as=trace',
      '<summary><span class="chip">fix</span><span class="subject">fix: commit 250 of a long branch</span>',
    ],
  ])('says the class of %s', async (_name, path, marked) => {
    expect(await said(path)).toContain(marked)
  })

  it('says the class of a commit on its page', async () => {
    const tip = /commit\/([0-9a-f]{40})/.exec(await said('/commits/long'))?.[1] ?? 'none'
    expect(await said(`/commit/${tip}`)).toContain('<h2><span class="chip">docs</span> docs: commit 251 of a long branch</h2>')
  })

  it('lists the tags that are versions by their order, newest first, and then the others by date', async () => {
    expect(
      [...(await said('/tags')).matchAll(/<li class="row"><a class="name" href="[^"]*"><span>([^<]*)<\/span><\/a>/g)].map((row) => row[1])
    ).toEqual(['v1.10.0', 'v1.9.0', 'v1.0.0', 'light', 'not-a-commit'])
  })

  it('names the newest version as the newest tag on the repository page', async () => {
    expect(await said('')).toContain('title="The newest tag">v1.10.0</a>')
  })
})
