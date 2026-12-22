import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'

const SPINNING = '/acme/public/tree/extra/spinning'

// context: every case here waits out the render's real deadline, so the file is kept apart from the specs that wait for nothing
describe('a README whose render never ends', () => {
  const temp = useTempDir()

  it('is shown as text once the deadline of its render passed, and says so', async () => {
    const pages = await startPages(
      temp.path,
      { extra: { 'spinning/README.md': STAND_IN.spin } },
      { options: { readmeWorker: STAND_IN_MODULE } }
    )
    const answer = await pages.forge.send('GET', SPINNING)
    await pages.forge.stop()
    expect(answer.body).toContain(
      `<p class="note">This README could not be rendered, so it is shown as text.</p><pre>${STAND_IN.spin}</pre></div></section>`
    )
  })

  it('keeps the instance answering while it runs', async () => {
    const pages = await startPages(
      temp.path,
      { extra: { 'spinning/README.md': STAND_IN.spin } },
      { env: { FORGE_REQUESTS_PER_MINUTE: '100000' }, options: { readmeWorker: STAND_IN_MODULE } }
    )
    let answered = false
    const page = pages.forge.send('GET', SPINNING).finally(() => {
      answered = true
    })
    // how: readiness is asked again and again until the page has its answer, so most of the asks fall while the worker spins
    const statuses = createSet<number>()
    while (!answered) statuses.add((await pages.forge.send('GET', '/readyz')).status)
    await page
    await pages.forge.stop()
    expect([...statuses]).toEqual([200])
  })

  it('renders the next README on a new worker', async () => {
    const pages = await startPages(
      temp.path,
      { extra: { 'spinning/README.md': STAND_IN.spin } },
      { options: { readmeWorker: STAND_IN_MODULE } }
    )
    await pages.forge.send('GET', SPINNING)
    const answer = await pages.forge.send('GET', '/acme/public/tree/extra/docs')
    await pages.forge.stop()
    expect(answer.body).toContain('<a href="/acme/public/blob/extra/docs/guide.md">Guide</a>')
  })
})
