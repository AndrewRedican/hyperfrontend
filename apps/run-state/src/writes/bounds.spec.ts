import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { RUN_BOUNDS } from '@hyperfrontend/forge/runs'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { END, GRAPH, MAIN_HEADER, MAIN_PLAN, running, runningPhase } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Writes a document as JSON text padded with a member the contract does not name to an exact size.
 *
 * @param document - What the write carries.
 * @param bytes - The size the text must have.
 * @returns The JSON text, of exactly that many bytes.
 */
function padded(document: object, bytes: number): string {
  const text = stringify(document)
  return `${text.slice(0, -1)},"pad":"${'x'.repeat(bytes - text.length - 9)}"}`
}

describe('the size of a write', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
    const session = service.session({ kind: 'main', run: '1' })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
  })

  after(async () => {
    await service.stop()
  })

  it.each([
    ['a header', 'attempts/2', MAIN_HEADER, RUN_BOUNDS.headerBytes, 201],
    ['a plan', 'attempts/1/plan', MAIN_PLAN, RUN_BOUNDS.planBytes, 200],
    ["a leg's report", 'attempts/1/legs/linux', running('linux'), RUN_BOUNDS.legReportBytes, 200],
    ["a phase's report", 'attempts/1/phases/plan', runningPhase('plan'), RUN_BOUNDS.phaseReportBytes, 200],
    ['an end', 'attempts/1/end', END, RUN_BOUNDS.endBytes, 200],
  ])('answers 413 to %s one byte over its bound, and takes one at it', async (_name, path, document, bytes, status) => {
    const attempt = path.startsWith('attempts/2') ? 2 : 1
    const { token } = service.session({ kind: 'main', run: '1', attempt })
    const send = async (size: number): Promise<number> =>
      (await service.send('PUT', `/v1/${TENANT}/runs/ci/1/${path}`, token, padded(document, size))).status
    expect({ over: await send(bytes + 1), at: await send(bytes) }).toEqual({ over: 413, at: status })
  })

  it('answers 413 to a graph one byte over its bound, and takes one at it', async () => {
    const { token } = service.session({ kind: 'main', run: '1' })
    const send = async (size: number): Promise<number> =>
      (await service.send('PUT', `/v1/${TENANT}/graph?host=ci&run=1&attempt=1`, token, padded(GRAPH, size))).status
    expect({ over: await send(RUN_BOUNDS.graphBytes + 1), at: await send(RUN_BOUNDS.graphBytes) }).toEqual({ over: 413, at: 200 })
  })
})
