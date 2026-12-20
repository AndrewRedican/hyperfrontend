import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { memoryFiles } from './__test-utils__/ci'
import { changeRunOf, fetchOf, outputLines, positiveIntegerOf, pullRequestIn, textOf, TRIGGERS, triggerOf } from './ci-run'

describe('textOf', () => {
  it.each([
    ['a text', 'main', 'main'],
    ['the empty text', '', null],
    ['no text', 5, null],
    ['nothing', undefined, null],
  ])('reads %s', (_case, value, expected) => {
    expect(textOf(value)).toBe(expected)
  })
})

describe('positiveIntegerOf', () => {
  it.each([
    ['7', 7],
    ['0', null],
    ['-1', null],
    ['1.5', null],
    ['x', null],
    ['99999999999999999', null],
    [null, null],
  ])('reads %j as %j', (text, expected) => {
    expect(positiveIntegerOf(text)).toBe(expected)
  })
})

describe('triggerOf', () => {
  it.each([
    ['push', 'push'],
    ['pull_request', 'change'],
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['pull_request_target', 'other'],
    ['constructor', 'other'],
    ['toString', 'other'],
    [null, 'other'],
  ])('reads the event %j as %j', (event, expected) => {
    expect(triggerOf(TRIGGERS, event)).toBe(expected)
  })
})

describe('pullRequestIn', () => {
  it('reads nothing without a payload', () => {
    expect(pullRequestIn(memoryFiles(), null)).toBeUndefined()
  })

  it('reads nothing from a payload that cannot be read', () => {
    expect(pullRequestIn(memoryFiles(), 'event.json')).toBeUndefined()
  })

  it.each([
    ['is no JSON', '{'],
    ['is null', 'null'],
    ['holds no pull request', '{"after":"abc"}'],
  ])('reads nothing from a payload that %s', (_case, text) => {
    expect(pullRequestIn(memoryFiles({ 'event.json': text }), 'event.json')).toBeUndefined()
  })

  it('reads the pull request of a payload', () => {
    expect(pullRequestIn(memoryFiles({ 'event.json': '{"pull_request":{"number":5}}' }), 'event.json')).toEqual({ number: 5 })
  })
})

describe('changeRunOf', () => {
  const pull = {
    number: 5,
    title: 'Add a login page',
    head: { sha: 'def', ref: 'topic', repo: { full_name: 'o/r' } },
    base: { sha: 'abc', ref: 'main', repo: { full_name: 'o/r' } },
    labels: [{ name: 'docs' }, { id: 1 }],
  }

  it('reads the change request, with the checkout it is told', () => {
    expect(changeRunOf(pull, 'head')).toEqual({
      id: '5',
      head: 'def',
      headBranch: 'topic',
      baseBranch: 'main',
      fork: false,
      labels: ['docs'],
      checkout: 'head',
      title: 'Add a login page',
    })
  })

  it.each([
    ['no pull request', undefined],
    ['a number that is text', { ...pull, number: '5' }],
    ['no head commit', { ...pull, head: { ref: 'topic' } }],
    ['no head branch', { ...pull, head: { sha: 'def' } }],
    ['no base branch', { ...pull, base: {} }],
  ])('reads none from %s', (_case, given) => {
    expect(changeRunOf(given, 'merged')).toBeNull()
  })

  it.each([
    ['in another repository', { sha: 'def', ref: 'topic', repo: { full_name: 'f/r' } }],
    ['whose repository is gone', { sha: 'def', ref: 'topic', repo: null }],
  ])('takes a head %s for a fork', (_case, head) => {
    expect(changeRunOf({ ...pull, head }, 'merged')?.fork).toBe(true)
  })

  it('reads a pull request without labels', () => {
    expect(changeRunOf({ ...pull, labels: undefined }, 'merged')?.labels).toEqual([])
  })

  it.each([
    ['empty', ''],
    ['no text', 5],
    ['missing', undefined],
  ])('reads a title that is %s as none', (_case, title) => {
    expect(changeRunOf({ ...pull, title }, 'merged')?.title).toBeNull()
  })
})

describe('outputLines', () => {
  it('writes one line per value, in order', () => {
    expect(outputLines({ 'has-work': 'true', digest_2: 'd' })).toBe('has-work=true\ndigest_2=d\n')
  })

  it('writes the empty text for an empty batch', () => {
    expect(outputLines({})).toBe('')
  })

  it.each(['has work', 'a=b', 'é', ''])('refuses the name %j', (name) => {
    expect(() => outputLines({ digest: 'd', [name]: 'x' })).toThrow(`${name} is no output name`)
  })

  it.each(['a\nb', 'a\rb'])('refuses the value %j, which spans lines', (value) => {
    expect(() => outputLines({ title: value })).toThrow('the value of title spans lines, which an output file reads as more outputs')
  })
})

describe('fetchOf', () => {
  it('answers the fetch it is given', () => {
    const fetch = async (): Promise<Response> => new Response('')
    expect(fetchOf({ files: memoryFiles(), fetch })).toBe(fetch)
  })

  it('sends through the global fetch when given none, looked up when called', async () => {
    const answered = new Response('from the global fetch')
    const fetch = fetchOf({ files: memoryFiles() })
    jest.stubGlobal('fetch', async () => answered)
    let received: unknown
    try {
      received = await fetch('https://api.example.com', {
        method: 'GET',
        headers: {},
        redirect: 'manual',
        signal: AbortSignal.timeout(1000),
      })
    } finally {
      jest.restoreAllMocks()
    }
    expect(received).toBe(answered)
  })
})
