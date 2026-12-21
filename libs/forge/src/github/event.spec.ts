import type { HostRecord } from '../rest/record'
import type { WebhookReading } from '../webhook'
import { createHash, createHmac } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  GITHUB_DEPLOYMENT_STATUS_EVENT,
  GITHUB_PUSH_EVENT,
  GITHUB_WORKFLOW_RUN,
  GITHUB_WORKFLOW_RUN_EVENT,
} from '../rest/__test-utils__/recorded/webhook-github'
import { githubWebhookTypeOf, readGithubWebhook } from './event'

const SECRET = 'a-webhook-secret'

// how: The key of a body: its SHA-256 in base64url.
function digestOf(body: string | Uint8Array): string {
  return createHash('sha256').update(body).digest('base64url')
}

// how: Reads a body delivered under an event, signed with the secret.
function read(event: string | undefined, body: string | Uint8Array): Promise<WebhookReading> {
  const headers = {
    'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`,
    ...(event === undefined ? {} : { 'x-github-event': event }),
  }
  return readGithubWebhook(headers, body, SECRET)
}

// how: Reads a workflow run delivery whose run is the recorded one with some members laid over.
function readRun(run: HostRecord): Promise<WebhookReading> {
  return read('workflow_run', stringify({ ...GITHUB_WORKFLOW_RUN_EVENT, workflow_run: { ...GITHUB_WORKFLOW_RUN, ...run } }))
}

describe('readGithubWebhook', () => {
  it('reads a push as a ref event, keyed by the digest of its body', async () => {
    const body = stringify(GITHUB_PUSH_EVENT)
    expect(await read('push', body)).toEqual({
      event: {
        kind: 'github',
        name: 'push',
        delivery: digestOf(body),
        type: 'ref',
        repository: { path: 'acme/app', url: 'https://github.com/acme/app' },
        ref: 'refs/heads/main',
        before: '6113728f27ae82c7b1a177c8d03f9e96e0adf246',
        after: 'acb5820ced9479c074f688cc328bf03f341a511d',
      },
      problem: null,
      member: null,
    })
  })

  it('reads a workflow run as a run event', async () => {
    const body = stringify(GITHUB_WORKFLOW_RUN_EVENT)
    expect((await read('workflow_run', body)).event).toEqual({
      kind: 'github',
      name: 'workflow_run',
      delivery: digestOf(body),
      type: 'run',
      repository: { path: 'acme/app', url: 'https://github.com/acme/app' },
      run: {
        id: '30433642',
        name: 'CI',
        url: 'https://github.com/acme/app/actions/runs/30433642',
        commit: 'acb5820ced9479c074f688cc328bf03f341a511d',
        refName: 'main',
        trigger: 'push',
        state: 'ended',
        outcome: 'failure',
      },
    })
  })

  it.each([
    ['requested', null, 'waiting', null],
    ['queued', null, 'waiting', null],
    ['in_progress', null, 'running', null],
    ['completed', 'success', 'ended', 'success'],
    ['completed', 'cancelled', 'ended', 'cancelled'],
    ['completed', 'skipped', 'ended', 'skipped'],
    ['completed', 'failure', 'ended', 'failure'],
    ['completed', 'timed_out', 'ended', 'failure'],
    ['completed', 'neutral', 'ended', 'failure'],
    ['completed', 'action_required', 'ended', 'failure'],
    ['completed', 'stale', 'ended', 'failure'],
    ['completed', 'startup_failure', 'ended', 'failure'],
  ])('reads a run %s with the conclusion %s as %s, %s', async (status, conclusion, state, outcome) => {
    const { event } = await readRun({ status, conclusion })
    expect(event?.type === 'run' ? { state: event.run.state, outcome: event.run.outcome } : event).toEqual({ state, outcome })
  })

  it.each([
    ['pull_request', 'change'],
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['repository_dispatch', 'other'],
    [null, 'other'],
  ])('reads the event %s as the trigger %s', async (name, trigger) => {
    const { event } = await readRun({ event: name })
    expect(event?.type === 'run' ? event.run.trigger : event).toBe(trigger)
  })

  it('reads members the delivery leaves null or out as null', async () => {
    const { event } = await readRun({ name: null, html_url: undefined, head_sha: '', head_branch: null })
    expect(event?.type === 'run' ? event.run : event).toEqual(
      expect.objectContaining({ name: null, url: null, commit: null, refName: null })
    )
  })

  it.each([
    ['a completed run with no conclusion', { conclusion: null }, '/workflow_run/conclusion'],
    ['a status that is not text', { status: 3 }, '/workflow_run/status'],
    ['an id past the safe integers', { id: 2 ** 53 }, '/workflow_run/id'],
    ['a negative id', { id: -1 }, '/workflow_run/id'],
    ['an id as text', { id: '30433642' }, '/workflow_run/id'],
    ['a name that is not text', { name: 5 }, '/workflow_run/name'],
  ])('refuses %s', async (_case, run, member) => {
    expect(await readRun(run)).toEqual({ event: null, problem: 'event', member })
  })

  it('refuses an id the body writes past 2^53, rather than read it wrong', async () => {
    const body = stringify(GITHUB_WORKFLOW_RUN_EVENT).replace('"id":30433642', '"id":9007199254740993')
    expect((await read('workflow_run', body)).member).toBe('/workflow_run/id')
  })

  describe('refuses a body that disagrees with its header', () => {
    it.each([
      ['a push under workflow_run', GITHUB_PUSH_EVENT, '/action'],
      ['a deployment status under workflow_run', GITHUB_DEPLOYMENT_STATUS_EVENT, '/action'],
      ['a deployment status relabelled with a run action', { ...GITHUB_DEPLOYMENT_STATUS_EVENT, action: 'completed' }, '/deployment'],
      ['a run without its workflow', { ...GITHUB_WORKFLOW_RUN_EVENT, workflow: undefined }, '/workflow'],
      ['a run whose run is no object', { ...GITHUB_WORKFLOW_RUN_EVENT, workflow_run: [GITHUB_WORKFLOW_RUN] }, '/workflow_run'],
    ])('%s', async (_case, body, member) => {
      expect((await read('workflow_run', stringify(body))).member).toBe(member)
    })

    it('a push without a pusher', async () => {
      expect((await read('push', stringify({ ...GITHUB_PUSH_EVENT, pusher: undefined }))).member).toBe('/pusher')
    })
  })

  it.each([
    ['a ref outside branches and tags', { ref: 'refs/pull/5/head' }, '/ref'],
    ['an object id of upper-case digits', { before: '6113728F27AE82C7B1A177C8D03F9E96E0ADF246' }, '/before'],
    ['ids of two lengths', { after: 'a'.repeat(64) }, '/after'],
    ['a repository without its path', { repository: { html_url: 'https://github.com/acme/app' } }, '/repository/full_name'],
    ['a page that is not text', { repository: { full_name: 'acme/app', html_url: 1 } }, '/repository/html_url'],
  ])('refuses a push with %s', async (_case, push, member) => {
    expect((await read('push', stringify({ ...GITHUB_PUSH_EVENT, ...push }))).member).toBe(member)
  })

  it('names the first member that failed where two fail', async () => {
    const body = stringify({ ...GITHUB_PUSH_EVENT, repository: {}, ref: 'main' })
    expect((await read('push', body)).member).toBe('/repository/full_name')
  })

  it('counts a member present only on the prototype as missing', async () => {
    const body = `{"__proto__":{"pusher":{"name":"someone"}},${stringify({ ...GITHUB_PUSH_EVENT, pusher: undefined }).slice(1)}`
    expect((await read('push', body)).member).toBe('/pusher')
  })

  it('refuses a delivery its secret did not sign', async () => {
    const body = stringify(GITHUB_PUSH_EVENT)
    expect(await readGithubWebhook({ 'x-github-event': 'push', 'x-hub-signature-256': `sha256=${'0'.repeat(64)}` }, body, SECRET)).toEqual({
      event: null,
      problem: 'signature',
      member: null,
    })
  })

  it.each([
    ['not UTF-8', new Uint8Array([0x7b, 0xff, 0x7d])],
    ['not JSON', 'push'],
    ['a JSON list', '[]'],
    ['JSON null', 'null'],
  ])('refuses a body that is %s', async (_case, body) => {
    expect(await read('push', body)).toEqual({ event: null, problem: 'body', member: null })
  })

  it("accepts another event without parsing its body, keyed by the body's digest", async () => {
    expect(await read('ping', 'not json')).toEqual({
      event: { kind: 'github', name: 'ping', delivery: digestOf('not json'), type: 'other' },
      problem: null,
      member: null,
    })
  })

  it('reads a delivery without an event header as another event, with no name', async () => {
    expect((await read(undefined, '{}')).event).toEqual({ kind: 'github', name: null, delivery: digestOf('{}'), type: 'other' })
  })
})

describe('githubWebhookTypeOf', () => {
  it.each([
    ['push', 'ref'],
    ['workflow_run', 'run'],
    ['deployment_status', 'other'],
    [['push', 'push'], 'other'],
    [undefined, 'other'],
  ])('reads %s as %s', (event, type) => {
    expect(githubWebhookTypeOf({ 'x-github-event': event })).toBe(type)
  })
})
