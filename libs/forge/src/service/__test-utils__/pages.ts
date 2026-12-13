import type { SpecForgeSetup } from './service'
import type { TransportForge } from './transport'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { dirname, join } from 'node:path'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { startTransport } from './transport'

/** An answer whose body is kept as bytes, for a file that is no text. */
export interface BytesAnswer {
  /** The status. */
  readonly status: number
  /** The headers, lower-case names. */
  readonly headers: Readonly<Record<string, string | undefined>>
  /** The body. */
  readonly body: Buffer
}

/** The commits of the history the pages' specs browse, by what they are. */
export interface PagesHistory {
  /** The first commit of `main`: one README. */
  readonly first: string
  /** The second commit of `main`, which `v1.0.0` and `light` name: the docs, the sources, a symbolic link and a submodule. */
  readonly docs: string
  /** The tip of `main`: the guide changed. */
  readonly main: string
  /** The tip of `feature/pages`, one commit after the docs. */
  readonly feature: string
  /** The one commit of `import`, which shares no commit with `main`. */
  readonly unrelated: string
  /** The blob the tag `not-a-commit` names. */
  readonly blob: string
  /** The tag object `v1.0.0` names. */
  readonly tag: string
  /** The tip of `big`, which adds a text file past 1 MiB; the docs' commit when the spec asked for no large files. */
  readonly big: string
}

/** Which heavier parts of the history a spec asks for; each costs its writing and its push. */
export interface PagesParts {
  /** Whether every Git call of the instance is written to the log `calls()` reads. */
  readonly logged?: boolean
  /** A binary and a text file past 1 MiB in `big/`, added by the tip of the branch `big`. */
  readonly big?: boolean
  /** A directory `many/` of 5,001 files, on the branch `many`. */
  readonly many?: boolean
  /** A branch `long` of 51 commits after the docs. */
  readonly long?: boolean
  /** A file of 24 MiB in `big/`, on the branch `huge`: more than a connection's buffers hold, so a client that reads nothing keeps its transfer in flight. */
  readonly huge?: boolean
  /** Files written on the branch `extra`, by path, in any directory but `docs`: READMEs of the shapes a spec is about. */
  readonly extra?: Readonly<Record<string, string | Buffer>>
}

/** An instance whose public repository holds a history to browse. */
export interface PagesForge extends TransportForge {
  /** The history's commits. */
  readonly history: PagesHistory
  /** Sends a request without a body and keeps the answer's bytes. */
  bytes(method: string, path: string, headers?: Readonly<Record<string, string>>): Promise<BytesAnswer>
}

/** The bytes of the picture in the history: a PNG's signature and a NUL, so it is binary by its first bytes too. */
export const PICTURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])

/** The README of `docs/` as the stand-in parser reads it: a link and a picture beside it, a link above the root, and HTML. */
export const DOCS_README = stringify({
  kind: 'root',
  children: [
    { kind: 'heading', depth: 1, children: [{ kind: 'text', value: 'Docs' }] },
    { kind: 'link', url: 'guide.md', children: [{ kind: 'text', value: 'Guide' }] },
    { kind: 'image', url: 'logo.png', alt: 'Logo' },
    { kind: 'link', url: '../../outside.md', children: [{ kind: 'text', value: 'Outside' }] },
    { kind: 'html', value: '<script>alert(1)</script>' },
  ],
})

/**
 * Sends a request with `node:http` and keeps the body as bytes.
 *
 * @param origin - The instance's origin.
 * @param method - The HTTP method.
 * @param path - The path and query.
 * @param headers - The request's headers, sent as given.
 * @returns The answer.
 */
function sendForBytes(origin: string, method: string, path: string, headers: Readonly<Record<string, string>>): Promise<BytesAnswer> {
  return createPromise((resolve, reject) => {
    const outgoing = request(`${origin}${path}`, { method, headers }, (incoming) => {
      const chunks: Buffer[] = []
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
      incoming.on('error', reject)
      incoming.on('end', () => {
        const answer: Record<string, string | undefined> = {}
        for (const [name, value] of entries(incoming.headers)) answer[name] = [value ?? []].flat().join(', ')
        resolve({ status: incoming.statusCode as number, headers: answer, body: Buffer.concat(chunks) })
      })
    })
    outgoing.on('error', reject)
    outgoing.end()
  })
}

/**
 * Starts an instance and pushes a history to `acme/public` for the pages to show: two commits and a tip on `main`, a branch whose name
 * holds a slash, an annotated and a plain tag, a tag that names a blob, a branch of an unrelated history, a file whose name needs
 * encoding, a symbolic link and a submodule; `acme/private` gets the first commit, and `acme/empty` none. The entries a working tree
 * cannot hold on every platform are written to the index alone. Every commit and tag is dated from the first commit and never from the
 * clock, so the order a page lists refs in is the same on every machine: the branches are as new as each other but the unrelated
 * history, which is older, and the annotated tag is newer than the commit it names.
 *
 * @param root - A directory of the spec's own.
 * @param parts - The heavier parts the spec asks for.
 * @param setup - What differs from the specs' instance.
 * @returns The instance, the history's commits and a sender that keeps bytes.
 *
 * @example A page of the pushed history
 * ```typescript
 * const pages = await startPages(temp.path)
 * const answer = await pages.forge.send('GET', '/acme/public/tree/feature/pages/docs')
 * ```
 */
export async function startPages(root: string, parts: PagesParts = {}, setup: Partial<SpecForgeSetup> = {}): Promise<PagesForge> {
  // why: the log of Git's calls costs a process of its own per call, so only a spec that reads it asks for it
  const transport = await startTransport(root, {
    ...setup,
    options: { ...(parts.logged === true ? {} : { git: ['git'] }), ...setup.options },
  })
  const { client, work, token } = transport
  const gitAt = (date: string, ...args: string[]): string => {
    const outcome = client.local(args, work, { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date })
    if (outcome.code !== 0) throw createError(`git ${args.join(' ')} failed:\n${outcome.stderr}`)
    return outcome.stdout.trim()
  }
  // why: a ref's page lists newest first and by name where two are as new, so dates read from the clock would order the refs by how fast the machine made them, differently from one run to the next
  const started = Number(client.local(['show', '--no-patch', '--format=%ct', 'HEAD'], work).stdout.trim())
  const git = (...args: string[]): string => gitAt(`@${started + 120} +0000`, ...args)
  // why: a call that reads many entries or commits costs one process where a call each would cost thousands, and a process is what a loaded Windows machine is slowest at
  const feed = (input: string, ...args: string[]): string => {
    const outcome = client.local(args, work, {}, input)
    if (outcome.code !== 0) throw createError(`git ${args.join(' ')} failed:\n${outcome.stderr}`)
    return outcome.stdout.trim()
  }
  const write = (files: Readonly<Record<string, string | Buffer>>): void => {
    for (const [name, content] of entries(files)) {
      const path = join(work, ...name.split('/'))
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content)
    }
    // why: adding everything would take the entries the index alone holds for deleted, so only the directories written are added
    git('add', ...createSet(keys(files).map((name) => name.slice(0, name.indexOf('/')))))
  }
  const push = async (...refs: string[]): Promise<void> => {
    const pushed = await client.run(['push', '--quiet', transport.url('public'), ...refs], token, work)
    if (pushed.code !== 0) throw createError(`the push of ${refs.join(' ')} failed:\n${pushed.stderr}`)
  }
  const first = git('rev-parse', 'HEAD')
  // why: Git on Windows refuses a path NTFS cannot hold unless it is told not to protect it, in the index as in a working tree, and a name with `?` is such a path; an instance on Windows still serves a repository that holds one, pushed from elsewhere
  git('config', 'core.protectNTFS', 'false')
  write({
    'docs/guide.md': '# Guide\n\nsecond line\nthird line\n',
    'docs/README.md': DOCS_README,
    'docs/logo.png': PICTURE,
    'docs/photo.JPG': PICTURE,
    'docs/drawing.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>\n',
    'src/main.ts': 'export const one = 1\nexport const two = 2\n',
    'bin/data.bin': Buffer.from([0, 1, 2, 3, 255]),
    'notes/README': 'Plain <notes>\n',
  })
  const target = join(root, 'client', 'target')
  writeFileSync(target, 'docs/guide.md')
  const blob = git('rev-parse', 'HEAD:README.md')
  // how: a symbolic link, a submodule and a name with `#` and `?` go into the index alone, since a working tree on Windows holds none of them
  const link = git('hash-object', '-w', target)
  git('update-index', '--add', '--cacheinfo', `120000,${link},link`)
  git('update-index', '--add', '--cacheinfo', `120000,${link},linked/README.md`)
  git('update-index', '--add', '--cacheinfo', `160000,${first},vendor/lib`)
  git('update-index', '--add', '--cacheinfo', `100644,${blob},docs/first steps #1?.md`)
  git('commit', '--quiet', '-m', 'add the docs')
  const docs = git('rev-parse', 'HEAD')
  gitAt(`@${started + 180} +0000`, 'tag', '-a', 'v1.0.0', '-m', 'the first release')
  git('tag', 'light')
  git('tag', 'not-a-commit', blob)
  git('branch', 'feature/pages')
  const commitTo = (branch: string, name: string, content: string | Buffer, message: string): string => {
    const path = join(work, ...name.split('/'))
    git('checkout', '--quiet', branch)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
    git('add', name)
    git('commit', '--quiet', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const feature = commitTo('feature/pages', 'docs/guide.md', '# Guide\n\nsecond line\nthe branch changed this line\n', 'work on the pages')
  const main = commitTo('main', 'docs/guide.md', '# Guide\n\nsecond line\nthird line, changed\n', 'change the guide')
  const unrelated = gitAt(`@${started + 60} +0000`, 'commit-tree', `${first}^{tree}`, '-m', 'an unrelated history')
  git('update-ref', 'refs/heads/import', unrelated)
  const branches = ['main', 'feature/pages', 'import']
  let big = docs
  if (parts.big === true) {
    git('branch', 'big', docs)
    commitTo('big', 'big/big.bin', Buffer.alloc(1500000, 0), 'add a large binary file')
    big = commitTo('big', 'big/big.txt', 'a line of a large text file\n'.repeat(45000), 'add a large text file')
    branches.push('big')
  }
  if (parts.huge === true) {
    git('branch', 'huge', docs)
    commitTo('huge', 'big/huge.bin', Buffer.alloc(25165824, 0), 'add a file no buffer holds')
    branches.push('huge')
  }
  if (parts.many === true) {
    git('checkout', '--quiet', '-b', 'many', docs)
    // how: the 5,001 empty files go into the index alone, as the entries above did: no page reads a working tree
    const empty = feed('', 'hash-object', '-w', '--stdin')
    const names = from({ length: 5001 }, (_, index) => `many/file-${`${index}`.padStart(4, '0')}`)
    feed(names.map((name) => `100644 ${empty}\t${name}\n`).join(''), 'update-index', '--index-info')
    git('commit', '--quiet', '-m', 'add many files')
    branches.push('many')
  }
  if (parts.long === true) {
    // how: the 51 commits are written by one import, each with its parent's tree, the first from the commit of the docs
    const commits = from({ length: 51 }, (_, index) => {
      const message = `commit ${index + 1} of a long branch`
      const head = `commit refs/heads/long\ncommitter Spec <spec@example.com> ${started + 120} +0000\ndata ${message.length + 1}\n${message}\n`
      return `${head}${index === 0 ? `from ${docs}\n` : ''}`
    })
    feed(commits.join(''), 'fast-import', '--quiet')
    branches.push('long')
  }
  if (parts.extra !== undefined) {
    git('checkout', '--quiet', '-b', 'extra', docs)
    write(parts.extra)
    git('commit', '--quiet', '-m', 'add more files')
    branches.push('extra')
  }
  await push(...branches, 'v1.0.0', 'light', 'not-a-commit')
  const privately = await client.run(['push', '--quiet', transport.url('private'), `${first}:refs/heads/main`], token, work)
  if (privately.code !== 0) throw createError(`the push to the private repository failed:\n${privately.stderr}`)
  await transport.api('PUT', '/repositories/acme/empty', transport.owner, { visibility: 'public', defaultBranch: 'main' })
  await transport.idle()
  transport.calls()
  return {
    ...transport,
    history: freeze({ first, docs, main, feature, unrelated, blob, tag: git('rev-parse', 'refs/tags/v1.0.0'), big }),
    bytes: (method, path, headers = {}) => sendForBytes(transport.forge.origin, method, path, headers),
  }
}
