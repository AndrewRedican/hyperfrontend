import { fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'

// note: Six files of Markdown no render of which ever ends, each of bytes of its own: one more than a renderer holds at once, of one rendering and four waiting.
const SPINNING = fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => [`spin/${name}.md`, `${STAND_IN.spin} ${name}\n`]))

// context: the case here waits out the render's real deadline, so the file is kept apart from the specs that wait for nothing
describe('a file of Markdown asked for while the renderer holds all it takes on', () => {
  const temp = useTempDir()

  it('is shown at once as its source, with a line that says to load the page again', async () => {
    const pages = await startPages(temp.path, { extra: SPINNING }, { options: { readmeWorker: STAND_IN_MODULE } })
    const asked = keys(SPINNING).map(async (path) => saidBy((await pages.forge.send('GET', `/acme/public/blob/extra/${path}`)).body))
    // how: five renders spin or wait for the deadline, so the first page to be answered is the one the renderer had no place for
    const first = await Promise.race(asked)
    await Promise.all(asked)
    await pages.forge.stop()
    expect([
      first.includes('<p class="note">The renderer is busy, so this file is shown as its source; reload the page to render it.</p>'),
      /<span class="l" id="L1">spin [a-f]\n<\/span>/.test(first),
    ]).toEqual([true, true])
  })
})
