import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'
import { STAND_IN_MODULE } from '../__test-utils__/readme-worker'

// context: the instance of this file writes every Git call to a log, which costs a process per call, so the case is kept apart from the specs that read no log
describe('a README the renderer keeps', () => {
  const temp = useTempDir()

  it('is read from no file when it is viewed at another revision', async () => {
    const pages = await startPages(temp.path, { logged: true }, { options: { readmeWorker: STAND_IN_MODULE } })
    await pages.forge.send('GET', '/acme/public/tree/main/docs')
    const first = pages.calls().filter((call) => call.includes('cat-file blob')).length
    await pages.forge.send('GET', '/acme/public/tree/v1.0.0/docs')
    const second = pages.calls().filter((call) => call.includes('cat-file blob')).length
    await pages.forge.stop()
    expect([first, second]).toEqual([1, 0])
  })
})
