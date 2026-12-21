import type { HostRecord } from '../rest/record'
import type { WebhookReading } from '../webhook'
import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GITLAB_PIPELINE_EVENT, GITLAB_PUSH_EVENT, GITLAB_TAG_PUSH_EVENT } from '../rest/__test-utils__/recorded/webhook-gitlab'
import { gitlabWebhookTypeOf, readGitlabWebhook } from './event'

const TOKEN = 'a-secret-token'
const PIPELINE = GITLAB_PIPELINE_EVENT['object_attributes'] as HostRecord

// how: The key of a body: its SHA-256 in base64url.
function digestOf(body: string): string {
  return createHash('sha256').update(body).digest('base64url')
}

// how: Reads a body delivered under an event with the secret token, and any other headers.
function read(event: string, body: string, headers: Readonly<Record<string, string | string[]>> = {}): Promise<WebhookReading> {
  return readGitlabWebhook({ 'x-gitlab-token': TOKEN, 'x-gitlab-event': event, ...headers }, body, TOKEN)
}

// how: Reads a pipeline delivery whose pipeline is the recorded one with some members laid over.
function readPipeline(pipeline: HostRecord): Promise<WebhookReading> {
  return read('Pipeline Hook', stringify({ ...GITLAB_PIPELINE_EVENT, object_attributes: { ...PIPELINE, ...pipeline } }))
}

describe('readGitlabWebhook', () => {
  it('reads a push as a ref event', async () => {
    const body = stringify(GITLAB_PUSH_EVENT)
    expect((await read('Push Hook', body)).event).toEqual({
      kind: 'gitlab',
      name: 'Push Hook',
      delivery: digestOf(body),
      type: 'ref',
      repository: { path: 'acme/app', url: 'https://gitlab.com/acme/app' },
      ref: 'refs/heads/main',
      before: '95790bf891e76fee5e1747ab589903a6a1f80f22',
      after: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7',
    })
  })

  it('reads a tag push as a ref event', async () => {
    const { event } = await read('Tag Push Hook', stringify(GITLAB_TAG_PUSH_EVENT))
    expect(event?.type === 'ref' ? event.ref : event).toBe('refs/tags/v1.0.0')
  })

  it('reads a pipeline as a run event', async () => {
    const { event } = await read('Pipeline Hook', stringify(GITLAB_PIPELINE_EVENT))
    expect(event?.type === 'run' ? { repository: event.repository, run: event.run } : event).toEqual({
      repository: { path: 'acme/app', url: 'https://gitlab.com/acme/app' },
      run: {
        id: '1500000001',
        name: 'Pipeline for branch: main',
        url: 'https://gitlab.com/acme/app/-/pipelines/1500000001',
        commit: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7',
        refName: 'main',
        trigger: 'push',
        state: 'ended',
        outcome: 'failure',
      },
    })
  })

  it.each([
    ['success', 'ended', 'success'],
    ['failed', 'ended', 'failure'],
    ['canceled', 'ended', 'cancelled'],
    ['skipped', 'ended', 'skipped'],
    ['running', 'running', null],
    ['canceling', 'running', null],
    ['created', 'waiting', null],
    ['pending', 'waiting', null],
    ['manual', 'waiting', null],
    ['scheduled', 'waiting', null],
    ['waiting_for_resource', 'waiting', null],
    ['preparing', 'waiting', null],
  ])('reads a pipeline %s as %s, %s', async (status, state, outcome) => {
    const { event } = await readPipeline({ status })
    expect(event?.type === 'run' ? { state: event.run.state, outcome: event.run.outcome } : event).toEqual({ state, outcome })
  })

  it.each([
    ['push', 'push'],
    ['merge_request_event', 'change'],
    ['web', 'manual'],
    ['schedule', 'schedule'],
    ['api', 'other'],
  ])('reads the source %s as the trigger %s', async (source, trigger) => {
    const { event } = await readPipeline({ source })
    expect(event?.type === 'run' ? event.run.trigger : event).toBe(trigger)
  })

  it('reads a pipeline without a name as one with no name', async () => {
    const { event } = await readPipeline({ name: null })
    expect(event?.type === 'run' ? event.run.name : event).toBeNull()
  })

  it.each([
    ['a push under Pipeline Hook', 'Pipeline Hook', GITLAB_PUSH_EVENT],
    ['a tag push under Push Hook', 'Push Hook', GITLAB_TAG_PUSH_EVENT],
    ['a push under Tag Push Hook', 'Tag Push Hook', GITLAB_PUSH_EVENT],
  ])('refuses %s by its object_kind', async (_case, event, body) => {
    expect((await read(event, stringify(body))).member).toBe('/object_kind')
  })

  it.each([
    ['a status that is not text', { status: null }, '/object_attributes/status'],
    ['an id past the safe integers', { id: 2 ** 53 }, '/object_attributes/id'],
  ])('refuses a pipeline with %s', async (_case, pipeline, member) => {
    expect((await readPipeline(pipeline)).member).toBe(member)
  })

  it('refuses a push of a project without its path', async () => {
    expect((await read('Push Hook', stringify({ ...GITLAB_PUSH_EVENT, project: { web_url: 'https://gitlab.com/acme/app' } }))).member).toBe(
      '/project/path_with_namespace'
    )
  })

  it('refuses a delivery without the secret token', async () => {
    expect((await readGitlabWebhook({ 'x-gitlab-event': 'Push Hook' }, stringify(GITLAB_PUSH_EVENT), TOKEN)).problem).toBe('signature')
  })

  describe('keys a delivery', () => {
    it.each([
      ['by webhook-id', { 'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek', 'idempotency-key': 'other' }, 'msg_p5jXN8AQM9LWM0D4loKWxJek'],
      ['by Idempotency-Key without webhook-id', { 'idempotency-key': '3b2411-01e2bb' }, '3b2411-01e2bb'],
      ['by Idempotency-Key where webhook-id holds a dot', { 'webhook-id': 'msg.1', 'idempotency-key': 'key_2' }, 'key_2'],
      ['by Idempotency-Key where webhook-id is repeated', { 'webhook-id': ['a', 'b'], 'idempotency-key': 'key_3' }, 'key_3'],
      ['by the digest of its body where neither holds a key', { 'webhook-id': '', 'idempotency-key': 'k'.repeat(256) }, digestOf('{}')],
    ])('%s', async (_case, headers, delivery) => {
      expect((await read('Job Hook', '{}', headers)).event?.delivery).toBe(delivery)
    })
  })

  it('accepts another event without parsing its body', async () => {
    expect((await read('Merge Request Hook', 'not json')).event).toEqual({
      kind: 'gitlab',
      name: 'Merge Request Hook',
      delivery: digestOf('not json'),
      type: 'other',
    })
  })

  it('refuses a body that is not JSON', async () => {
    expect((await read('Push Hook', 'not json')).problem).toBe('body')
  })
})

describe('gitlabWebhookTypeOf', () => {
  it.each([
    ['Push Hook', 'ref'],
    ['Tag Push Hook', 'ref'],
    ['Pipeline Hook', 'run'],
    ['Job Hook', 'other'],
    ['toString', 'other'],
    [undefined, 'other'],
  ])('reads %s as %s', (event, type) => {
    expect(gitlabWebhookTypeOf({ 'X-Gitlab-Event': event })).toBe(type)
  })
})
