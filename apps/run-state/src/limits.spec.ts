import type { Running, Session } from './__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, endedTask, GRAPH, running, runningTask } from './__test-utils__/documents'
import { runRunState, SETTINGS, TENANT } from './__test-utils__/run'
import { addressKey } from './limits'

describe('addressKey', () => {
  it.each([
    ['', 'unknown'],
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '::ffff:203.0.113.7'],
    ['2001:db8:1:2:aaaa::1', '2001:db8:1:2'],
    ['2001:db8:1:2::9', '2001:db8:1:2'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:db8::', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
  ])('counts a read of %j against %j', (address, key) => {
    expect(addressKey(address)).toBe(key)
  })
})

describe('the limits', () => {
  let service: Running

  before(async () => {
    service = await runRunState({
      settings: { ...SETTINGS, writeLimits: { perCredential: { limit: 3, perMs: 60000 }, perRun: { limit: 3, perMs: 60000 } } },
      env: { RUN_STATE_READS_PER_MINUTE: '2' },
    })
  })

  after(async () => {
    await service.stop()
  })

  it('answers 429 with the time to wait to the read past the count of an address', async () => {
    await service.send('GET', `/v1/${TENANT}/graph`)
    await service.send('HEAD', `/v1/${TENANT}/graph`)
    const answer = await service.send('GET', `/v1/${TENANT}/graph`)
    expect({ status: answer.status, wait: answer.headers.get('retry-after') !== null }).toEqual({ status: 429, wait: true })
  })

  it('never counts a write as a read', async () => {
    expect((await service.session({ kind: 'main', run: '1' }).open()).status).toBe(201)
  })

  it('answers 429 to the write past the count of one credential, and takes the same write from another', async () => {
    const session = service.session({ kind: 'main', run: '2' })
    await session.open()
    await session.end()
    await session.end()
    const statuses = [(await session.end()).status, (await service.session({ kind: 'main', run: '2' }).end()).status]
    expect(statuses).toEqual([429, 200])
  })

  it('answers 429 to a write that ends nothing past the count of its run', async () => {
    await service.session({ kind: 'main', run: '3' }).open()
    await service.session({ kind: 'main', run: '3' }).open()
    await service.session({ kind: 'main', run: '3' }).open()
    expect((await service.session({ kind: 'main', run: '3' }).plan()).status).toBe(429)
  })

  it('counts the graph against its run', async () => {
    await service.session({ kind: 'main', run: '4' }).open()
    await service.session({ kind: 'main', run: '4' }).open()
    await service.session({ kind: 'main', run: '4' }).open()
    expect((await service.session({ kind: 'main', run: '4' }).graph(GRAPH)).status).toBe(429)
  })

  it.each([
    ['the end of a leg', (session: Session) => session.leg(ended('linux'))],
    [
      'a write of tasks that holds an end',
      (session: Session) => session.tasks('linux', [runningTask('forge:test'), endedTask('forge:lint')]),
    ],
    ['the end of the attempt', (session: Session) => session.end()],
  ])('never counts %s against a run whose count is spent', async (name, write) => {
    const run = `${name.length}`
    const first = service.session({ kind: 'change', run })
    await first.open()
    await first.plan()
    await service.session({ kind: 'change', run }).leg(running('linux'))
    expect((await write(service.session({ kind: 'change', run }))).status).toBe(200)
  })
})
