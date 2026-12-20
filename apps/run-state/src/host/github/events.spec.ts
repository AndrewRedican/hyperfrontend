import type { QueuedRun } from '@hyperfrontend/forge/runs'
import type { Answer, Running } from '../../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, RUN_PAGES } from '../../__test-utils__/documents'
import { runRunState, TENANT, WEBHOOK_SECRET, WORKFLOWS } from '../../__test-utils__/run'
import { deliver, delivery, signatureOf, workflowRun } from './__test-utils__/deliveries'

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): unknown {
  return { status: answer.status, body: answer.body }
}

describe('the deliveries of the CI host', () => {
  let service: Running
  let runs = 9000

  /**
   * Reads the runs the service lists as queued.
   *
   * @returns Their attempts, as `<run>/<attempt>`.
   */
  async function queued(): Promise<string[]> {
    const { runs: listed } = (await service.send('GET', `/v1/${TENANT}/queued`)).body as { runs: QueuedRun[] }
    return listed.map(({ ref }) => `${ref.run}/${ref.attempt}`)
  }

  /**
   * Names a run no other test delivers.
   *
   * @returns The run's id.
   */
  function fresh(): number {
    return (runs += 1)
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  describe('that are refused', () => {
    it('answers 404 for a tenant no repository with a webhook is set for', async () => {
      expect((await deliver(service, delivery('requested', workflowRun(fresh())), { tenant: 'acme-private' })).status).toBe(404)
    })

    it('answers 413 for a body over 256 KiB, before its signature is read', async () => {
      expect((await deliver(service, 'x'.repeat(262145), { signature: null })).status).toBe(413)
    })

    it('answers 401 for a delivery without a signature', async () => {
      expect((await deliver(service, delivery('requested', workflowRun(fresh())), { signature: null })).status).toBe(401)
    })

    it('answers 401 for a delivery signed with another secret', async () => {
      const body = JSON.stringify(delivery('requested', workflowRun(fresh())))
      expect((await deliver(service, body, { signature: signatureOf(body, `${WEBHOOK_SECRET}-other`) })).status).toBe(401)
    })

    it('answers 401 before it reads a body that is no JSON', async () => {
      expect((await deliver(service, '{', { signature: signatureOf('}') })).status).toBe(401)
    })

    it('answers 403 for a delivery that names another repository', async () => {
      expect((await deliver(service, delivery('requested', workflowRun(fresh()), 43))).status).toBe(403)
    })

    it('answers 403 for a delivery that names no repository', async () => {
      expect((await deliver(service, { action: 'requested', workflow_run: workflowRun(fresh()) })).status).toBe(403)
    })

    it('answers 403 for a body that is no object', async () => {
      expect((await deliver(service, [delivery('requested', workflowRun(fresh()))])).status).toBe(403)
    })

    it('answers 422 for a queued run whose page is not below the run pages, naming the member', async () => {
      const run = workflowRun(fresh(), { html_url: 'https://ci.example.com/other/app/runs/1' })
      expect(seen(await deliver(service, delivery('requested', run)))).toEqual({
        status: 422,
        body: { schema: 1, code: 'invalid', member: 'url' },
      })
    })

    it.each([
      ['a run id no run has', { id: 'a/b' }],
      ['an attempt written as text', { run_attempt: '1' }],
      ['an attempt of zero', { run_attempt: 0 }],
    ])('answers 422 for an end with %s', async (_title, overrides) => {
      expect(seen(await deliver(service, delivery('completed', workflowRun(fresh(), overrides))))).toEqual({
        status: 422,
        body: { schema: 1, code: 'invalid', member: 'ref' },
      })
    })
  })

  describe('that are ignored', () => {
    it('answers 204 to a ping', async () => {
      expect((await deliver(service, { zen: 'Keep it logically awesome.' }, { event: 'ping' })).status).toBe(204)
    })

    it('answers 204 to an event other than a workflow run', async () => {
      expect((await deliver(service, delivery('requested', workflowRun(fresh())), { event: 'check_run' })).status).toBe(204)
    })

    it('answers 204 to a run of a workflow that is not listed, and lists nothing', async () => {
      const run = fresh()
      const answer = await deliver(service, delivery('requested', workflowRun(run, { path: '.ci/workflows/other.yml' })))
      expect({ status: answer.status, listed: (await queued()).includes(`${run}/1`) }).toEqual({ status: 204, listed: false })
    })

    it('answers 204 to a delivery without a run', async () => {
      expect((await deliver(service, { action: 'requested', repository: { id: 42 } })).status).toBe(204)
    })

    it('answers 204 to a run that started, and lists nothing', async () => {
      const run = fresh()
      const answer = await deliver(service, delivery('in_progress', workflowRun(run)))
      expect({ status: answer.status, listed: (await queued()).includes(`${run}/1`) }).toEqual({ status: 204, listed: false })
    })
  })

  describe('of a run the host queued', () => {
    it('lists the run, as the host described it', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      const { runs: listed } = (await service.send('GET', `/v1/${TENANT}/queued`)).body as { runs: QueuedRun[] }
      expect(listed.find((entry) => entry.ref.run === `${run}`)).toEqual({
        ref: { host: 'ci', run: `${run}`, attempt: 1 },
        commit: COMMIT,
        branch: 'count-reads',
        change: { id: '218', title: 'Count reads by address', branch: 'count-reads' },
        trigger: 'change',
        workflow: WORKFLOWS[0],
        url: `${RUN_PAGES}${run}`,
        actor: 'octocat',
        queuedAt: service.clock.now,
      })
    })

    it('answers 202 for the run it stored', async () => {
      expect((await deliver(service, delivery('requested', workflowRun(fresh())))).status).toBe(202)
    })

    it('answers 204 for the same run delivered again, and lists it once', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      const again = await deliver(service, delivery('requested', workflowRun(run)))
      expect({ status: again.status, listed: (await queued()).filter((entry) => entry === `${run}/1`) }).toEqual({
        status: 204,
        listed: [`${run}/1`],
      })
    })

    it('lists the try of a run that was run again beside the first', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      await deliver(service, delivery('requested', workflowRun(run, { run_attempt: 2 })))
      expect((await queued()).filter((entry) => entry.startsWith(`${run}/`))).toEqual([`${run}/1`, `${run}/2`])
    })

    it('says in its log line which run it stored', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      expect(service.written.filter((line) => line.includes(`run=ci/${run}/1`))).toEqual([expect.stringContaining('queued=stored')])
    })

    it('ignores a run whose attempt is already open', async () => {
      const run = fresh()
      await service.session({ kind: 'change', run: `${run}` }).open()
      const answer = await deliver(service, delivery('requested', workflowRun(run)))
      expect({ status: answer.status, listed: (await queued()).includes(`${run}/1`) }).toEqual({ status: 204, listed: false })
    })

    it('takes the run off the list when its attempt opens', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      await service.session({ kind: 'change', run: `${run}` }).open()
      expect((await queued()).includes(`${run}/1`)).toBe(false)
    })

    it("says in the open's log line which run it took off", async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      await service.session({ kind: 'change', run: `${run}` }).open()
      expect(service.written.filter((line) => line.includes(`run=ci/${run}/1`))).toEqual([
        expect.stringContaining('queued=stored'),
        expect.stringContaining('queued=removed'),
      ])
    })
  })

  describe('of a run that ended', () => {
    it('takes the run off the list, and answers 202', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      const answer = await deliver(service, delivery('completed', workflowRun(run)))
      expect({ status: answer.status, listed: (await queued()).includes(`${run}/1`) }).toEqual({ status: 202, listed: false })
    })

    it('says in its log line which run it removed', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      await deliver(service, delivery('completed', workflowRun(run)))
      expect(service.written.filter((line) => line.includes(`run=ci/${run}/1`))).toEqual([
        expect.stringContaining('queued=stored'),
        expect.stringContaining('queued=removed'),
      ])
    })

    it('answers 204 where the run was not on the list', async () => {
      expect((await deliver(service, delivery('completed', workflowRun(fresh())))).status).toBe(204)
    })

    it('writes no line of a run that was not on the list', async () => {
      const run = fresh()
      await deliver(service, delivery('completed', workflowRun(run)))
      expect(service.written.filter((line) => line.includes(`run=ci/${run}/1`))).toEqual([])
    })

    it('leaves no run on the list when it arrives before the run was queued', async () => {
      const run = fresh()
      await deliver(service, delivery('completed', workflowRun(run)))
      const late = await deliver(service, delivery('requested', workflowRun(run)))
      expect({ status: late.status, listed: (await queued()).includes(`${run}/1`) }).toEqual({ status: 204, listed: false })
    })

    it('leaves the other tries of the run on the list', async () => {
      const run = fresh()
      await deliver(service, delivery('requested', workflowRun(run)))
      await deliver(service, delivery('requested', workflowRun(run, { run_attempt: 2 })))
      await deliver(service, delivery('completed', workflowRun(run)))
      expect((await queued()).filter((entry) => entry.startsWith(`${run}/`))).toEqual([`${run}/2`])
    })
  })

  describe('the list of queued runs', () => {
    it('is read with a weak entity tag, kept five seconds', async () => {
      const answer = await service.send('GET', `/v1/${TENANT}/queued`)
      expect({ cache: answer.headers.get('cache-control'), tagged: /^W\/"[0-9a-f]{32}"$/.test(answer.headers.get('etag') ?? '') }).toEqual({
        cache: 'public, max-age=5',
        tagged: true,
      })
    })

    it('answers 404 for a tenant nobody may read', async () => {
      expect((await service.send('GET', '/v1/acme-private/queued')).status).toBe(404)
    })
  })
})

describe('the deliveries of a repository whose webhook has no secret set', () => {
  it('answer 404, as for a tenant with no webhook', async () => {
    const service = await runRunState({ env: { RUN_STATE_WEBHOOK_ACME: undefined } })
    const answer = await deliver(service, delivery('requested', workflowRun(1)))
    await service.stop()
    expect(answer.status).toBe(404)
  })
})

describe('the count of deliveries', () => {
  it('answers 429 to the 121st delivery of a repository inside a minute', async () => {
    const service = await runRunState()
    const statuses: number[] = []
    for (let sent = 0; sent < 121; sent++) {
      statuses.push((await deliver(service, { zen: 'Design for failure.' }, { event: 'ping' })).status)
    }
    await service.stop()
    expect({ last: statuses[120], before: statuses.slice(0, 120).every((status) => status === 204) }).toEqual({ last: 429, before: true })
  })

  it('does not count a delivery that names another repository', async () => {
    const service = await runRunState()
    for (let sent = 0; sent < 120; sent++) {
      await deliver(service, delivery('requested', workflowRun(1), 43))
    }
    const answer = await deliver(service, { zen: 'Design for failure.' }, { event: 'ping' })
    await service.stop()
    expect(answer.status).toBe(204)
  })
})
