import type { PagesForge } from '../__test-utils__/pages'
import type { SpecAnswer } from '../__test-utils__/service'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { ODD_BRANCH, ODD_PATH, startPages } from '../__test-utils__/pages'

const ORIGIN = 'http://127.0.0.1:8080'

// note: Every header a server might take its own name or scheme from, each naming a host that is not the instance's.
const ELSEWHERE = {
  Host: 'elsewhere.example',
  'X-Forwarded-Host': 'elsewhere.example',
  'X-Forwarded-Proto': 'https',
  'X-Forwarded-For': '203.0.113.9',
  Forwarded: 'for=203.0.113.9;host=elsewhere.example;proto=https',
  Referer: 'https://elsewhere.example/acme/public',
}

// note: The odd branch and file as a client that encodes nothing but a space writes them into a request's target.
const BRANCH = ODD_BRANCH
const FILE_HREF = ODD_PATH.replaceAll(' ', '%20')
const DIRECTORY_HREF = FILE_HREF.slice(0, FILE_HREF.indexOf('/'))

// note: What a name of the odd part would read as were any of it written without escaping: the elements it opens, and its quotes and ampersands.
const UNESCAPED = ['<b>', '<i>', '<names>', '"<', `&'`, '& more', '&co']

const SCRIPT = '"><script>alert(1)</script>'

describe('a page asked for by a request that names another host', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Tells what of the other host an answer holds, and the canonical address it names.
   *
   * @param path - The path asked for under the headers that name another host.
   * @returns The status, whether the body or any header names the other host, and the canonical address.
   */
  const told = async (path: string): Promise<Readonly<Record<string, unknown>>> => {
    const answer = await pages.target('GET', path, ELSEWHERE)
    const texts = [answer.body]
    answer.headers.forEach((value) => texts.push(value))
    return {
      status: answer.status,
      elsewhere: texts.some((text) => text.includes('elsewhere.example')),
      canonical: /<link rel="canonical" href="([^"]*)">/.exec(answer.body)?.[1] ?? null,
    }
  }

  before(async () => {
    pages = await startPages(temp.path)
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['the home page', '/'],
    ['the About page', '/-/about'],
    ['the page of a namespace', '/acme'],
    ["a repository's own page", '/acme/public'],
    ['a directory', '/acme/public/tree/main/docs'],
    ['a file', '/acme/public/blob/main/docs/guide.md'],
    ['the branches', '/acme/public/branches'],
    ['the tags', '/acme/public/tags'],
  ])("names the canonical address of %s from the instance's own origin", async (_name, path) => {
    expect(await told(path)).toEqual({ status: 200, elsewhere: false, canonical: `${ORIGIN}${path}` })
  })

  it.each([
    ['the changes of a branch', '/acme/public/changes/main'],
    ['the commits of a branch', '/acme/public/commits/main'],
    ['a comparison', '/acme/public/compare/v1.0.0...main'],
    ['the page of a repository without a commit', '/acme/empty'],
    ['the sign-in', '/-/auth/sign-in'],
  ])('writes nothing of the other host into %s', async (_name, path) => {
    expect(await told(path)).toMatchObject({ elsewhere: false })
  })

  it("writes a repository's clone address from the instance's own origin", async () => {
    expect((await pages.target('GET', '/acme/public', ELSEWHERE)).body).toContain(`<code data-copy>${ORIGIN}/acme/public.git</code>`)
  })

  it("writes the push that fills an empty repository from the instance's own origin", async () => {
    expect((await pages.target('GET', '/acme/empty', ELSEWHERE)).body).toContain(`git push ${ORIGIN}/acme/empty.git HEAD:refs/heads/main`)
  })

  it('writes nothing of the other host into the answer for an unknown path', async () => {
    expect(await told('/acme/gone')).toEqual({ status: 404, elsewhere: false, canonical: null })
  })
})

describe('a page about names that hold what HTML reads as markup', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let tip = ''

  /**
   * Asks for a path as it is written and tells what of the odd names the page holds.
   *
   * @param target - The request's target, `{tip}` for the id of the odd branch's tip.
   * @param escaped - What the page reads when the name it shows is escaped.
   * @returns The status, the pieces of a name written without escaping, and whether the escaped name is there.
   */
  const shown = async (target: string, escaped: string): Promise<Readonly<Record<string, unknown>>> => {
    const answer = await pages.target('GET', target.replace('{tip}', tip))
    return {
      status: answer.status,
      unescaped: UNESCAPED.filter((piece) => answer.body.includes(piece)),
      escaped: answer.body.includes(escaped),
    }
  }

  before(async () => {
    pages = await startPages(temp.path, { odd: true })
    tip = /commit\/([0-9a-f]{40})/.exec((await pages.target('GET', `/acme/public/commits/${BRANCH}`)).body)?.[1] ?? ''
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['the root of the branch', `/acme/public/tree/${BRANCH}`, '<span>say &quot;&lt;b&gt;&amp;&#39;</span>'],
    ['the root of the branch read for its code', `/acme/public/tree/${BRANCH}?as=inspect`, '<span>say &quot;&lt;b&gt;&amp;&#39;</span>'],
    [
      'the root of the branch read for what happens',
      `/acme/public/tree/${BRANCH}?as=trace`,
      'add &quot;odd&quot; &lt;names&gt; &amp; more',
    ],
    ['the directory', `/acme/public/tree/${BRANCH}/${DIRECTORY_HREF}`, '<span>&quot;&lt;i&gt;&amp;&#39;.md</span>'],
    ['the file', `/acme/public/blob/${BRANCH}/${FILE_HREF}`, '<span class="here">&quot;&lt;i&gt;&amp;&#39;.md</span>'],
    ['the file beside its directory', `/acme/public/blob/${BRANCH}/${FILE_HREF}?as=inspect`, '<span>&quot;&lt;i&gt;&amp;&#39;.md</span>'],
    ['the file at the commit', `/acme/public/blob/{tip}/${FILE_HREF}`, '<span class="here">&quot;&lt;i&gt;&amp;&#39;.md</span>'],
    ['the commits of the branch', `/acme/public/commits/${BRANCH}`, '<code>it&#39;s&amp;co</code>'],
    ['the changes of the branch', `/acme/public/changes/${BRANCH}`, 'say &quot;&lt;b&gt;&amp;&#39;/&quot;&lt;i&gt;&amp;&#39;.md</a>'],
    ['the commit', '/acme/public/commit/{tip}', 'add &quot;odd&quot; &lt;names&gt; &amp; more'],
    ['the comparison', `/acme/public/compare/main...${BRANCH}`, '<code>it&#39;s&amp;co</code>'],
    ['the branches', '/acme/public/branches', '<span>it&#39;s&amp;co</span>'],
    [
      'the rows of the directory unfolded',
      `/acme/public/fold/{tip}/${DIRECTORY_HREF}?at=${BRANCH}`,
      '<span>&quot;&lt;i&gt;&amp;&#39;.md</span>',
    ],
    ['the rows of the root unfolded', `/acme/public/fold/{tip}?at=${BRANCH}`, '<span>say &quot;&lt;b&gt;&amp;&#39;</span>'],
  ])('escapes every name on %s', async (_name, target, escaped) => {
    expect(await shown(target, escaped)).toEqual({ status: 200, unescaped: [], escaped: true })
  })

  it.each([
    ['the directory', `/acme/public/tree/${BRANCH}/${DIRECTORY_HREF}`, `/acme/public/tree/it&#39;s%26co/say%20%22%3Cb%3E%26&#39;`],
    [
      'the file',
      `/acme/public/blob/${BRANCH}/${FILE_HREF}`,
      `/acme/public/blob/it&#39;s%26co/say%20%22%3Cb%3E%26&#39;/%22%3Ci%3E%26&#39;.md`,
    ],
  ])('names the canonical address of %s by its encoded segments', async (_name, target, canonical) => {
    expect((await pages.target('GET', target)).body).toContain(`<link rel="canonical" href="${ORIGIN}${canonical}">`)
  })

  it.each([
    [
      'the directory',
      `/acme/public/tree/${BRANCH}/${DIRECTORY_HREF}`,
      'say &quot;&lt;b&gt;&amp;&#39; at it&#39;s&amp;co · acme/public · Spec Forge',
    ],
    [
      'the file',
      `/acme/public/blob/${BRANCH}/${FILE_HREF}`,
      'say &quot;&lt;b&gt;&amp;&#39;/&quot;&lt;i&gt;&amp;&#39;.md at it&#39;s&amp;co · acme/public · Spec Forge',
    ],
  ])('escapes the title of %s', async (_name, target, title) => {
    expect((await pages.target('GET', target)).body).toContain(`<title>${title}</title>`)
  })

  it('links the bytes of the file by its encoded segments', async () => {
    expect((await pages.target('GET', `/acme/public/blob/${BRANCH}/${FILE_HREF}`)).body).toContain(
      `<a href="/acme/public/raw/it&#39;s%26co/say%20%22%3Cb%3E%26&#39;/%22%3Ci%3E%26&#39;.md">`
    )
  })

  it('returns from the sign-in to the page by its address, encoded once more', async () => {
    expect((await pages.target('GET', `/acme/public/tree/${BRANCH}`)).body).toContain(
      `<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fpublic%2Ftree%2Fit&#39;s%26co">Sign in</a>`
    )
  })
})

describe('a page asked for by an address written to break out of it', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a target as it is written and tells what of it the answer holds.
   *
   * @param target - The request's target.
   * @returns The status, whether the body opens the script the target wrote, and whether the answer has the header the target wrote.
   */
  const broken = async (target: string): Promise<readonly [status: number, script: boolean, header: boolean]> => {
    const answer: SpecAnswer = await pages.target('GET', target)
    return [answer.status, answer.body.includes('<script>alert'), answer.headers.has('x-injected')]
  }

  before(async () => {
    pages = await startPages(temp.path)
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['a namespace', `/${SCRIPT}`],
    ['a repository', `/acme/${SCRIPT}`],
    ['a revision', `/acme/public/tree/${SCRIPT}`],
    ['a directory', `/acme/public/tree/main/${SCRIPT}`],
    ['a file', `/acme/public/blob/main/docs/${SCRIPT}`],
    ['a commit', `/acme/public/commit/${SCRIPT}`],
    ['a comparison', `/acme/public/compare/main...${SCRIPT}`],
    ['a fragment', `/acme/public/fold/${SCRIPT}`],
  ])('answers markup written as %s as an unknown path, and writes none of it back', async (_name, target) => {
    expect(await broken(target)).toEqual([404, false, false])
  })

  it.each([
    ['a directory', '/acme/public/tree/main/docs%0aX-Injected:%20yes'],
    ['a repository', '/acme/public%0d%0aX-Injected:%20yes'],
    ['a file', '/acme/public/blob/main/docs/guide.md%0d%0aX-Injected:%20yes'],
    ['a fragment', '/acme/public/peek/main%0d%0aX-Injected:%20yes/docs/guide.md'],
  ])('refuses a line break written into the address of %s, and answers no header of its making', async (_name, target) => {
    expect(await broken(target)).toEqual([400, false, false])
  })

  it.each([
    ['the home page', '/'],
    ['the About page', '/-/about'],
    ['the page of a namespace', '/acme'],
    ["a repository's own page", '/acme/public'],
    ['a directory', '/acme/public/tree/main/docs'],
    ['a file', '/acme/public/blob/main/docs/guide.md'],
    ['the commits of a branch', '/acme/public/commits/main'],
    ['the branches', '/acme/public/branches'],
  ])('writes no markup and no header a query of %s holds', async (_name, path) => {
    expect(await broken(`${path}?x=${SCRIPT}&y=%0d%0aX-Injected:%20yes`)).toEqual([200, false, false])
  })

  it('returns from the sign-in to a page with the query it was asked with, encoded', async () => {
    expect((await pages.target('GET', `/acme/public?x=${SCRIPT}`)).body).toContain(
      '<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fpublic%3Fx%3D%2522%253E%253Cscript%253Ealert%25281%2529%253C%252Fscript%253E">Sign in</a>'
    )
  })

  it.each([
    ['a stance', `/acme/public?as=${SCRIPT}`],
    ['a face of a file', `/acme/public/blob/main/docs/guide.md?face=${SCRIPT}`],
  ])('reads markup written as %s as no choice at all', async (_name, target) => {
    expect(await broken(target)).toEqual([200, false, false])
  })

  it.each([
    ['a class of changes', `/acme/public/changes/main?class=${SCRIPT}`],
    ['a page of changes', `/acme/public/changes/main?page=${SCRIPT}`],
    ['a page of commits', `/acme/public/commits/main?page=${SCRIPT}`],
    ['where a page of repositories starts', `/?after=${SCRIPT}`],
    ['where a preference returns to', '/-/prefer?look=dark&back=%2Facme%0d%0aX-Injected:%20yes'],
  ])('refuses markup or a line break written as %s', async (_name, target) => {
    expect(await broken(target)).toEqual([400, false, false])
  })

  it.each([
    ['another origin', '%2F%2Felsewhere.example%2F'],
    ['an address with a scheme', 'https:%2F%2Felsewhere.example%2F'],
    ['a path a browser reads as another origin', '%2F%5Celsewhere.example'],
  ])('sends a reader who sets a preference back to no %s', async (_name, back) => {
    const answer = await pages.target('GET', `/-/prefer?look=dark&back=${back}`)
    expect([answer.status, answer.headers.get('location')]).toEqual([400, null])
  })

  it('sends a reader who sets a preference back to the page they came from', async () => {
    const answer = await pages.target('GET', '/-/prefer?stance=trace&back=%2Facme%2Fpublic%3Fpage%3D2')
    expect([answer.status, answer.headers.get('location')]).toEqual([303, '/acme/public?page=2'])
  })
})
