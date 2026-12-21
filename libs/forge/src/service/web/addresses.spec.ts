import type { Revision, WebAddresses } from '../../address/types'
import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { addressesOf, repositoryAt } from '../../hosts'
import { startPages } from '../__test-utils__/pages'

// note: The revisions an address can name, by what the specs call them; the commit is the tip of the branch whose name holds a slash.
const REVISIONS = ['the default branch', 'a branch whose name holds a slash', 'a tag', 'a commit'] as const

const ENCODED = 'docs/first steps #1?.md'

describe('the addresses written for a repository of an instance', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let addresses: WebAddresses

  /**
   * Answers a revision by what the specs call it.
   *
   * @param name - One of the names of the table.
   * @returns What an address is written for.
   */
  const revisionOf = (name: (typeof REVISIONS)[number]): Revision => {
    if (name === 'the default branch') return { kind: 'default' }
    if (name === 'a branch whose name holds a slash') return { kind: 'branch', name: 'feature/pages' }
    return name === 'a tag' ? { kind: 'tag', name: 'v1.0.0' } : { kind: 'commit', id: pages.history.feature }
  }

  /**
   * Asks the instance for an address as a browser would: without its fragment.
   *
   * @param address - An address the package wrote, or `null` for a page the host has not.
   * @returns The status and the body.
   */
  const visit = async (address: string | null): Promise<readonly [status: number, body: string]> => {
    if (address === null) throw createError('the package wrote no address for this page')
    const url = createURL(address)
    const answer = await pages.forge.send('GET', `${url.pathname}${url.search}`)
    return [answer.status, answer.body]
  }

  before(async () => {
    pages = await startPages(temp.path)
    const { origin } = pages.forge
    const repository = repositoryAt(`${origin}/acme/public.git`, { '127.0.0.1': { kind: 'forge', origin } })
    if (repository === null) throw createError('the clone address of the instance names no repository')
    addresses = addressesOf(repository)
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('answers the clone address with the page of the repository', async () => {
    const [status, body] = await visit(addresses.clone())
    expect([status, body.includes('<div class="clone"><code data-copy>')]).toEqual([200, true])
  })

  it('answers the home address with the page of the repository', async () => {
    const [status, body] = await visit(addresses.repository.base)
    expect([status, body.includes('<div class="clone"><code data-copy>')]).toEqual([200, true])
  })

  it('answers the address of a commit with its page', async () => {
    const [status, body] = await visit(addresses.commit(pages.history.main))
    expect([status, body.includes(`<code class="id">${pages.history.main}</code>`)]).toEqual([200, true])
  })

  it('answers the address of a comparison with its page', async () => {
    const [status, body] = await visit(addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'branch', name: 'feature/pages' }))
    expect([status, body.includes('<span class="add">+the branch changed this line</span>')]).toEqual([200, true])
  })

  it('answers the address of a comparison against the default branch with its page', async () => {
    const [status, body] = await visit(addresses.compare({ kind: 'commit', id: pages.history.docs }, { kind: 'default' }))
    expect([status, body.includes('<span class="add">+third line, changed</span>')]).toEqual([200, true])
  })

  it.each(REVISIONS)('answers the address of a directory at %s with its page', async (name) => {
    const [status, body] = await visit(addresses.directory({ revision: revisionOf(name), path: 'docs' }))
    expect([status, body.includes('<span>guide.md</span></a>')]).toEqual([200, true])
  })

  it.each(REVISIONS)('answers the address of the root at %s with its page', async (name) => {
    const [status, body] = await visit(addresses.directory({ revision: revisionOf(name), path: '' }))
    expect([status, body.includes('<li class="row dir" data-fold="')]).toEqual([200, true])
  })

  it.each(REVISIONS)('answers the address of a file at %s with its page', async (name) => {
    const [status, body] = await visit(addresses.file({ revision: revisionOf(name), path: 'docs/guide.md', lines: { from: 3, to: null } }))
    expect([status, body.includes('<span class="l" id="L3">')]).toEqual([200, true])
  })

  it.each(REVISIONS)('answers the address of a file whose name needs encoding at %s with its page', async (name) => {
    const [status, body] = await visit(addresses.file({ revision: revisionOf(name), path: ENCODED }))
    expect([status, body.includes('<span class="l" id="L1">Widgets\n</span>')]).toEqual([200, true])
  })

  it.each(REVISIONS)("answers the address of a file's bytes at %s with the bytes", async (name) => {
    const [status, body] = await visit(addresses.raw({ revision: revisionOf(name), path: ENCODED }))
    expect([status, body]).toEqual([200, 'Widgets\n'])
  })

  it.each(['the default branch', 'a tag', 'a commit'] as const)('reads the address of a file at %s back as its path', (name) => {
    expect(addresses.read(addresses.file({ revision: revisionOf(name), path: ENCODED }) ?? '')).toEqual({ kind: 'file', path: ENCODED })
  })

  it.each(['the default branch', 'a tag', 'a commit'] as const)('reads the address of a directory at %s back as its path', (name) => {
    expect(addresses.read(addresses.directory({ revision: revisionOf(name), path: 'docs' }) ?? '')).toEqual({
      kind: 'directory',
      path: 'docs',
    })
  })
})
