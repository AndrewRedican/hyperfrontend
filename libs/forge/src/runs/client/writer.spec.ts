import { describe, expect, it } from '@hyperfrontend/testing'
import { END, ENDED_TASK, GRAPH, HEADER, LEG, PLAN } from '../__test-utils__/documents'
import { harness, REF } from './__test-utils__/harness'
import { PHASE, requested, RUNNING_LEG, RUNNING_TASK } from './__test-utils__/reports'

const ATTEMPT = '/v1/acme-app/runs/ci/8127/attempts/1'

describe('runStateClient writer', () => {
  it('sends each write to its resource, in the order given', async () => {
    const { writer, calls } = harness()
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.leg(REF, RUNNING_LEG)
    await writer.tasks(REF, 'linux', [RUNNING_TASK])
    await writer.leg(REF, LEG)
    await writer.phase(REF, PHASE)
    await writer.close(REF, END)
    await writer.settle()
    expect(requested(calls)).toEqual([
      `PUT ${ATTEMPT}`,
      `PUT ${ATTEMPT}/plan`,
      `PUT ${ATTEMPT}/phases/plan`,
      `PUT ${ATTEMPT}/legs/linux`,
      `POST ${ATTEMPT}/legs/linux/tasks`,
      `PUT ${ATTEMPT}/legs/linux`,
      `PUT ${ATTEMPT}/end`,
    ])
  })

  it('carries a document as the body of its write', async () => {
    const { writer, calls } = harness()
    await writer.open(REF, HEADER)
    await writer.settle()
    expect(calls[0]?.body).toEqual(HEADER)
  })

  it("carries an ended test task's coverage as it was given", async () => {
    const { writer, calls } = harness()
    const coverage = { lines: { covered: 9, total: 10 }, branches: { covered: 0, total: 0 }, functions: { covered: 3, total: 3 } }
    await writer.tasks(REF, 'linux', [{ ...ENDED_TASK, coverage }])
    await writer.settle()
    expect(calls[0]?.body).toEqual({ schema: 1, tasks: [{ ...ENDED_TASK, coverage }] })
  })

  it('proves the writer with a bearer token and says the body is JSON', async () => {
    const { writer, calls } = harness()
    await writer.open(REF, HEADER)
    await writer.settle()
    expect(calls[0]?.headers).toEqual({
      Authorization: expect.stringMatching(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/),
      Accept: 'application/json',
      'Content-Type': 'application/json',
    })
  })

  it('asks the workload token for the audience it was given', async () => {
    const { writer, asked } = harness()
    await writer.open(REF, HEADER)
    await writer.settle()
    expect(asked).toEqual(['acme-run-state'])
  })

  it('batches the task reports given while the leg waits into one write', async () => {
    const { writer, calls } = harness()
    await writer.leg(REF, RUNNING_LEG)
    await writer.tasks(REF, 'linux', [RUNNING_TASK])
    await writer.tasks(REF, 'linux', [{ ...RUNNING_TASK, id: 'lib-forge:test' }])
    await writer.tasks(REF, 'linux', [ENDED_TASK])
    await writer.settle()
    expect(calls.map((call) => call.body)).toEqual([
      RUNNING_LEG,
      { schema: 1, tasks: [RUNNING_TASK, { ...RUNNING_TASK, id: 'lib-forge:test' }, ENDED_TASK] },
    ])
  })

  it('sends nothing for no task reports', async () => {
    const { writer, calls } = harness()
    await writer.tasks(REF, 'linux', [])
    await writer.settle()
    expect(calls).toEqual([])
  })

  it("sends a leg's reports only after the header and the plan given before them", async () => {
    const { writer, calls } = harness()
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.leg(REF, RUNNING_LEG)
    await writer.settle()
    expect(requested(calls)).toEqual([`PUT ${ATTEMPT}`, `PUT ${ATTEMPT}/plan`, `PUT ${ATTEMPT}/legs/linux`])
  })

  it("sends an attempt's end only after every leg's reports given before it", async () => {
    const { writer, calls } = harness()
    await writer.leg(REF, LEG)
    await writer.leg(REF, { ...LEG, leg: 'windows' })
    await writer.close(REF, END)
    await writer.settle()
    expect(requested(calls)).toEqual([`PUT ${ATTEMPT}/legs/linux`, `PUT ${ATTEMPT}/legs/windows`, `PUT ${ATTEMPT}/end`])
  })

  it('writes the graph with the attempt that writes it in the query', async () => {
    const { client, calls, writer } = harness()
    await client.putGraph?.(REF, GRAPH)
    await writer.settle()
    expect(requested(calls)).toEqual(['PUT /v1/acme-app/graph?host=ci&run=8127&attempt=1'])
  })

  it('answers nothing undelivered once the service took every write', async () => {
    const { writer } = harness()
    await writer.open(REF, HEADER)
    await writer.close(REF, END)
    expect(await writer.settle()).toEqual([])
  })

  it('sends nothing for an attempt of another host', async () => {
    const { writer, calls } = harness()
    await writer.open({ ...REF, host: 'other' }, HEADER)
    await writer.settle()
    expect(calls).toEqual([])
  })

  it('answers a write for an attempt of another host as refused', async () => {
    const { writer } = harness()
    await writer.open({ ...REF, host: 'other' }, HEADER)
    expect(await writer.settle()).toEqual([
      { write: 'open', ref: { ...REF, host: 'other' }, name: null, tasks: [], ends: false, why: 'refused', detail: 'host' },
    ])
  })
})
