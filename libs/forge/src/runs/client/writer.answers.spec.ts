import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { END, ENDED_TASK, HEADER, LEG, PLAN } from '../__test-utils__/documents'
import { harness, REF, refusal } from './__test-utils__/harness'
import { requested, RUNNING_LEG, RUNNING_TASK } from './__test-utils__/reports'

const ATTEMPT = '/v1/acme-app/runs/ci/8127/attempts/1'

describe('runStateClient writer, on a missing prerequisite', () => {
  it("sends the header, the plan and the leg's running report again before task reports", async () => {
    const { writer, calls } = harness([200, 200, 200, refusal(409, 'leg-unknown')])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.leg(REF, RUNNING_LEG)
    await writer.tasks(REF, 'linux', [RUNNING_TASK])
    await writer.settle()
    expect(requested(calls).slice(3)).toEqual([
      `POST ${ATTEMPT}/legs/linux/tasks`,
      `PUT ${ATTEMPT}`,
      `PUT ${ATTEMPT}/plan`,
      `PUT ${ATTEMPT}/legs/linux`,
      `POST ${ATTEMPT}/legs/linux/tasks`,
    ])
  })

  it("sends the header, the plan and the leg's running report again before the leg's end", async () => {
    const { writer, calls } = harness([200, 200, 200, refusal(409, 'leg-unknown')])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.leg(REF, RUNNING_LEG)
    await writer.leg(REF, LEG)
    await writer.settle()
    expect(calls.slice(3).map((call) => call.body)).toEqual([LEG, HEADER, PLAN, RUNNING_LEG, LEG])
  })

  it("sends the header and the plan again before a leg's running report", async () => {
    const { writer, calls } = harness([200, 200, refusal(409, 'plan-unknown')])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.leg(REF, RUNNING_LEG)
    await writer.settle()
    expect(calls.slice(2).map((call) => call.body)).toEqual([RUNNING_LEG, HEADER, PLAN, RUNNING_LEG])
  })

  it('sends the header again before the end', async () => {
    const { writer, calls } = harness([200, refusal(409, 'attempt-unknown')])
    await writer.open(REF, HEADER)
    await writer.close(REF, END)
    await writer.settle()
    expect(calls.slice(1).map((call) => call.body)).toEqual([END, HEADER, END])
  })

  it('keeps the first header it was given', async () => {
    const { writer, calls } = harness([200, 200, refusal(409, 'attempt-unknown')])
    await writer.open(REF, HEADER)
    await writer.open(REF, { ...HEADER, title: 'another' })
    await writer.close(REF, END)
    await writer.settle()
    expect(calls[3]?.body).toEqual(HEADER)
  })

  it('sends the write once more where it kept no prerequisite', async () => {
    const { writer, calls } = harness([refusal(409, 'leg-unknown')])
    await writer.tasks(REF, 'linux', [ENDED_TASK])
    await writer.settle()
    expect(requested(calls)).toEqual([`POST ${ATTEMPT}/legs/linux/tasks`, `POST ${ATTEMPT}/legs/linux/tasks`])
  })

  it('answers the task reports it lost when the service lacked a prerequisite twice', async () => {
    const { writer } = harness([refusal(409, 'leg-unknown'), refusal(409, 'leg-unknown')])
    await writer.tasks(REF, 'linux', [ENDED_TASK])
    expect(await writer.settle()).toEqual([
      { write: 'tasks', ref: REF, name: 'linux', tasks: [ENDED_TASK], ends: true, why: 'refused', detail: 'leg-unknown' },
    ])
  })
})

describe('runStateClient writer, on a refusal', () => {
  it('stops writing the run once the credential is refused', async () => {
    const { writer, calls } = harness([401])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.settle()
    expect(requested(calls)).toEqual([`PUT ${ATTEMPT}`])
  })

  it('answers every write of a stopped run as stopped', async () => {
    const { writer } = harness([refusal(403, 'scope')])
    await writer.open(REF, HEADER)
    await writer.close(REF, END)
    expect((await writer.settle()).map(({ write, why, detail }) => ({ write, why, detail }))).toEqual([
      { write: 'open', why: 'stopped', detail: 'scope' },
      { write: 'close', why: 'stopped', detail: 'scope' },
    ])
  })

  it('says once that it stopped writing the run', async () => {
    const { writer, notices } = harness([401, 401])
    await writer.open(REF, HEADER)
    await writer.open({ ...REF, attempt: 2 }, HEADER)
    await writer.settle()
    expect(notices).toEqual(['The run-state service refused the credential (401); nothing more of run 8127 is sent.'])
  })

  it('loses a refused write and goes on', async () => {
    const { writer, calls } = harness([refusal(409, 'attempt-differs')])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.settle()
    expect(requested(calls)).toEqual([`PUT ${ATTEMPT}`, `PUT ${ATTEMPT}/plan`])
  })

  it('says once for each code that a write was lost', async () => {
    const { writer, notices } = harness([refusal(422, 'invalid'), refusal(422, 'invalid'), 413])
    await writer.open(REF, HEADER)
    await writer.plan(REF, PLAN)
    await writer.phase(REF, { schema: 1, phase: 'plan', state: 'running', startedAt: 1 })
    await writer.settle()
    expect(notices).toEqual([
      'A write of open was refused (invalid) and is lost; the writer goes on.',
      'A write of phase was refused (413) and is lost; the writer goes on.',
    ])
  })

  it('says nothing where it was given nowhere to say it', async () => {
    const { writer } = harness([413], { notice: undefined })
    await writer.open(REF, HEADER)
    expect((await writer.settle()).length).toBe(1)
  })
})

describe('runStateClient writer, when the service does not answer', () => {
  it('loses a write that ends nothing after three tries', async () => {
    const { writer, clock } = harness(() => 503)
    await writer.open(REF, HEADER)
    const undelivered = await writer.settle()
    expect({ undelivered, waits: clock.waits }).toEqual({
      undelivered: [{ write: 'open', ref: REF, name: null, tasks: [], ends: false, why: 'unanswered', detail: '503' }],
      waits: [1000, 2000],
    })
  })

  it('keeps sending an end until the patience runs out', async () => {
    const { writer, calls } = harness(() => 'silence')
    await writer.close(REF, END)
    await writer.settle(36000)
    // why: sent at 0, 1, 3, 6, 16 and 26 seconds; the next would leave at the deadline itself, when nothing more is sent
    expect(calls.length).toBe(6)
  })

  it('answers an end it could not deliver in time', async () => {
    const { writer } = harness(() => 503)
    await writer.close(REF, END)
    expect(await writer.settle(5000)).toEqual([
      { write: 'close', ref: REF, name: null, tasks: [], ends: true, why: 'unanswered', detail: '503' },
    ])
  })

  it('gives up what waited behind a write that ran out of patience without sending it', async () => {
    const { writer } = harness(() => 503)
    await writer.leg(REF, LEG)
    await writer.close(REF, END)
    expect((await writer.settle(0)).map(({ write, detail }) => ({ write, detail }))).toEqual([
      { write: 'leg', detail: '503' },
      { write: 'close', detail: 'unsent' },
    ])
  })

  it('keeps to the soonest deadline of the settles that wait', async () => {
    const { writer, clock } = harness(() => 503)
    await writer.close(REF, END)
    const settles = [writer.settle(60000), writer.settle(6000), writer.settle(30000)]
    await promiseAll(settles)
    expect(clock.waits).toEqual([1000, 2000, 3000])
  })

  it('answers each write it could not deliver once', async () => {
    const { writer } = harness(() => 503)
    await writer.close(REF, END)
    await writer.settle(0)
    expect(await writer.settle(0)).toEqual([])
  })
})
