import type { SpecInstance } from './__test-utils__/instance'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { issueOwnerToken } from '@hyperfrontend/forge/service'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { gitClient, killGitCalls } from './__test-utils__/git-client'
import { startInstance, stopInstances } from './__test-utils__/instance'
import { ownerApi } from './__test-utils__/owner-api'
import { README_WORKER } from './__test-utils__/readme-worker'
import { SPEC_SETTINGS } from './__test-utils__/settings'

/** This repository's README, the first the instance will show. */
const REPOSITORY_README = readFileSync(fileURLToPath(createURL('../../../README.md', import.meta.url)), 'utf8')

/** The README's second-level headings, as the renderer writes them: read from the README, so a rewrite of it cannot strand the spec. */
const REPOSITORY_HEADINGS = [...REPOSITORY_README.matchAll(/^## (.+)$/gm)].map(([, text]) => `<h2>${text}</h2>`)

/** The most Markdown Forge renders, which is the most a hostile README can make the parser read. */
const MOST_BYTES = 65536

// note: The line above a README the renderer gave up on, and the one above a README it had no turn for.
const GAVE_UP = 'This README could not be rendered, so it is shown as text.'
const BUSY = 'The README renderer is busy'

// note: 60s bounds the wait on a README a loaded machine renders past its deadline at the first try, or has no worker ready for; the page is asked for again until then.
const RENDER_MS = 60000

/** The READMEs pushed, by directory: shapes on which the parser is far from linear, each as long as a README may be. */
const SHAPES = {
  references: `[x]: /y\n\n${'[x] '.repeat(MOST_BYTES)}`.slice(0, MOST_BYTES),
  stars: '*a'.repeat(MOST_BYTES / 2),
  probed: `[z]: /y\n\n${'[z] '.repeat(MOST_BYTES)}`.slice(0, MOST_BYTES),
}

describe('a README on the linter’s parser', () => {
  let work: ReturnType<typeof createTempDir>
  let instance: SpecInstance
  const page = async (path: string): Promise<string> => (await fetch(`${instance.origin}${path}`)).text()
  // how: a worker that was ended is started anew, and a page asked for while it starts on a loaded machine says the renderer is busy and to ask again
  const decided = (path: string): Promise<string> =>
    waitUntil(async () => ((text) => (text.includes(BUSY) ? undefined : text))(await page(path)), { timeout: RENDER_MS, interval: 100 })

  before(async () => {
    work = createTempDir({ prefix: 'service-forge-readme-' })
    const dataDir = work.mkdir('data')
    const git = gitClient(work.mkdir('home'))
    instance = await startInstance({ dataDir, readmeWorker: README_WORKER })
    const token = await issueOwnerToken({ dataDir, settings: SPEC_SETTINGS, scopes: ['git:write', 'admin'], days: 1, name: 'spec' })
    await ownerApi(instance.origin, token)('PUT', '/repositories/spec/readme', { visibility: 'public', defaultBranch: 'main' })
    const source = work.mkdir('source')
    writeFileSync(join(source, 'README.md'), REPOSITORY_README)
    for (const [name, text] of entries(SHAPES)) {
      mkdirSync(join(source, name))
      writeFileSync(join(source, name, 'README.md'), text)
    }
    await git.ok(['init', '--quiet', '--initial-branch=main', source])
    await git.ok(['add', '.'], { cwd: source })
    await git.ok(['commit', '--quiet', '--message', 'Add the READMEs'], { cwd: source })
    await git.ok(['push', '--quiet', `${instance.origin}/spec/readme.git`, 'main'], { cwd: source, token })
  })

  after(async () => {
    killGitCalls()
    await stopInstances()
    work.remove()
  })

  it('shows this repository’s README with each of its headings', async () => {
    const shown = await waitUntil(
      async () => {
        const text = await page('/spec/readme')
        return REPOSITORY_HEADINGS.every((heading) => text.includes(heading)) ? text : undefined
      },
      { timeout: RENDER_MS, interval: 100 }
    )
    expect(shown).not.toContain(GAVE_UP)
  })

  it('gives up on 64 KiB of reference uses, or renders them', async () => {
    expect(await decided('/spec/readme/tree/main/references')).toMatch(/could not be rendered, so it is shown as text|<p><a /)
  })

  it('gives up on 64 KiB of unclosed emphasis, or renders it', async () => {
    expect(await decided('/spec/readme/tree/main/stars')).toMatch(/could not be rendered, so it is shown as text|<p><em>a<\/em>/)
  })

  it('answers its probe all the while the parser is at work', async () => {
    const statuses: number[] = []
    let working = true
    const shows = decided('/spec/readme/tree/main/probed').finally(() => (working = false))
    while (working) statuses.push((await fetch(`${instance.origin}/readyz`)).status)
    await shows
    expect([...createSet(statuses)]).toEqual([200])
  })
})
