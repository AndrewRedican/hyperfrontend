import type { HostRecord } from '../rest/record'
import type { WebhookReading } from '../webhook'
import { createHash, createHmac } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  FORGEJO_PUSH_EVENT,
  FORGEJO_WORKFLOW_JOB_EVENT,
  forgejoActionRunEvent,
  forgejoRun,
  forgejoWorkflowRunEvent,
} from '../rest/__test-utils__/recorded/webhook-forgejo'
import { forgejoWebhookTypeOf, readForgejoWebhook } from './event'

const SECRET = 'a-webhook-secret'

// how: The key of a body: its SHA-256 in base64url.
function digestOf(body: string): string {
  return createHash('sha256').update(body).digest('base64url')
}

// how: Reads a body delivered under a type, signed with the secret; Forgejo indents what it sends.
function read(type: string, body: HostRecord | string, prefix = 'forgejo'): Promise<WebhookReading> {
  const text = typeof body === 'string' ? body : stringify(body, null, 2)
  const signature = createHmac('sha256', SECRET).update(text).digest('hex')
  return readForgejoWebhook({ [`x-${prefix}-signature`]: signature, [`x-${prefix}-event-type`]: type }, text, SECRET)
}

describe('readForgejoWebhook', () => {
  it('reads a push as a ref event, keyed by the digest of its body', async () => {
    const body = stringify(FORGEJO_PUSH_EVENT, null, 2)
    expect((await read('push', body)).event).toEqual({
      kind: 'forgejo',
      name: 'push',
      delivery: digestOf(body),
      type: 'ref',
      repository: { path: 'acme/app', url: 'https://codeberg.org/acme/app' },
      ref: 'refs/heads/main',
      before: '6113728f27ae82c7b1a177c8d03f9e96e0adf246',
      after: 'acb5820ced9479c074f688cc328bf03f341a511d',
    })
  })

  it('reads a run of the workflow run family as a run event', async () => {
    const { event } = await read('workflow_run_failure', forgejoWorkflowRunEvent('run_completed', 'failure'))
    expect(event?.type === 'run' ? { repository: event.repository, run: event.run } : event).toEqual({
      repository: { path: 'acme/app', url: 'https://codeberg.org/acme/app' },
      run: {
        id: '9001',
        name: 'ci.yml',
        url: 'https://codeberg.org/acme/app/actions/runs/7',
        commit: 'acb5820ced9479c074f688cc328bf03f341a511d',
        refName: 'main',
        trigger: 'push',
        state: 'ended',
        outcome: 'failure',
      },
    })
  })

  it.each([
    ['success', 'ended', 'success'],
    ['failure', 'ended', 'failure'],
    ['cancelled', 'ended', 'cancelled'],
    ['skipped', 'ended', 'skipped'],
    ['running', 'running', null],
    ['waiting', 'waiting', null],
    ['blocked', 'waiting', null],
  ])('reads workflow_run_%s as %s, %s', async (status, state, outcome) => {
    const { event } = await read(`workflow_run_${status}`, forgejoWorkflowRunEvent('run_status_changed', status))
    expect(event?.type === 'run' ? { state: event.run.state, outcome: event.run.outcome } : event).toEqual({ state, outcome })
  })

  it.each([
    ['action_run_success', 'success', 'success', 'success'],
    ['action_run_failure', 'failure', 'cancelled', 'cancelled'],
    ['action_run_failure', 'failure', 'unknown', null],
  ])('reads %s over a run %s as the outcome %s', async (type, action, status, outcome) => {
    const { event } = await read(type, forgejoActionRunEvent(action, status))
    expect(event?.type === 'run' ? event.run.outcome : event).toBe(outcome)
  })

  it('keys the two deliveries of one completed run apart, one per family', async () => {
    const current = await read('workflow_run_success', forgejoWorkflowRunEvent('run_completed', 'success'))
    const deprecated = await read('action_run_success', forgejoActionRunEvent('success', 'success'))
    expect(current.event?.delivery).not.toBe(deprecated.event?.delivery)
  })

  it("reads a pull request's run by the number Forgejo gives in place of a branch", async () => {
    const run = { ...forgejoRun('running'), prettyref: '#5', event: 'pull_request' }
    const { event } = await read('workflow_run_running', { action: 'run_status_changed', run })
    expect(event?.type === 'run' ? { refName: event.run.refName, trigger: event.run.trigger } : event).toEqual({
      refName: '#5',
      trigger: 'change',
    })
  })

  describe('refuses a body that disagrees with its type', () => {
    it.each([
      ['a job event under a run type', 'workflow_run_failure', FORGEJO_WORKFLOW_JOB_EVENT, '/action'],
      [
        'a job event relabelled with a run action',
        'workflow_run_failure',
        { ...FORGEJO_WORKFLOW_JOB_EVENT, action: 'run_completed' },
        '/job',
      ],
      ['a run that is no object', 'workflow_run_failure', { action: 'run_completed', run: 'failure' }, '/run'],
      [
        'a failure type over a run that succeeded',
        'workflow_run_failure',
        forgejoWorkflowRunEvent('run_completed', 'success'),
        '/run/status',
      ],
      ['an action_run_failure type over a success', 'action_run_failure', forgejoActionRunEvent('success', 'success'), '/action'],
      ['an action run without its prior status', 'action_run_success', { action: 'success', run: forgejoRun('success') }, '/prior_status'],
      ['an action run whose run is no object', 'action_run_success', { action: 'success', prior_status: 'running', run: null }, '/run'],
      ['a push without a pusher', 'push', { ...FORGEJO_PUSH_EVENT, pusher: undefined }, '/pusher'],
    ])('%s', async (_case, type, body, member) => {
      expect((await read(type, body)).member).toBe(member)
    })
  })

  it('refuses a run without the repository it belongs to', async () => {
    const run = { ...forgejoRun('success'), repository: null }
    expect((await read('workflow_run_success', { action: 'run_completed', run })).member).toBe('/run/repository/full_name')
  })

  it("reads Gitea's push, under Gitea's headers alone", async () => {
    const { event } = await read('push', FORGEJO_PUSH_EVENT, 'gitea')
    expect(event?.type).toBe('ref')
  })

  it("reads Gitea's run event as another event", async () => {
    const { event } = await read('workflow_run', '{"action":"completed"}', 'gitea')
    expect(event?.type).toBe('other')
  })

  it('accepts a job event without parsing its body', async () => {
    expect((await read('workflow_job_failure', 'not json')).event).toEqual({
      kind: 'forgejo',
      name: 'workflow_job_failure',
      delivery: digestOf('not json'),
      type: 'other',
    })
  })

  it('refuses a delivery its secret did not sign', async () => {
    expect((await readForgejoWebhook({ 'x-forgejo-event-type': 'push' }, '{}', SECRET)).problem).toBe('signature')
  })
})

describe('forgejoWebhookTypeOf', () => {
  it.each([
    [{ 'x-forgejo-event-type': 'push' }, 'ref'],
    [{ 'x-forgejo-event-type': 'workflow_run_waiting' }, 'run'],
    [{ 'x-forgejo-event-type': 'action_run_failure' }, 'run'],
    [{ 'x-forgejo-event-type': 'action_run_recover' }, 'other'],
    [{ 'x-forgejo-event-type': 'workflow_run_unknown' }, 'other'],
    [{ 'x-forgejo-event-type': 'workflow_job_failure' }, 'other'],
    [{ 'x-forgejo-event': 'push' }, 'other'],
    [{ 'x-gitea-event-type': 'push' }, 'ref'],
    [{ 'x-forgejo-event-type': 'issues', 'x-gitea-event-type': 'push' }, 'other'],
    [{ 'x-forgejo-event-type': ['push', 'push'] }, 'other'],
  ])('reads %j as %s', (headers, type) => {
    expect(forgejoWebhookTypeOf(headers)).toBe(type)
  })
})
