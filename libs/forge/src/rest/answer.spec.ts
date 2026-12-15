import type { RestAnswer } from './answer'
import { describe, expect, it } from '@hyperfrontend/testing'
import { failureOf, jsonOf, readBody } from './answer'

const FAILED = { host: 'A host', call: 'GET /repos/acme/app', token: 'a-token', limitPhrase: /secondary rate limit/i }

// how: An answer with a status, some headers and a body.
function answer(status: number, headers: Record<string, string> = {}, body: unknown = ''): RestAnswer {
  return { status, headers: new Headers(headers), text: typeof body === 'string' ? body : JSON.stringify(body) }
}

// how: The message of a failure with a body, past what names the call.
function quoted(body: unknown): string {
  return failureOf(answer(400, {}, body), FAILED).message.slice('A host answered 400 to GET /repos/acme/app'.length)
}

describe('readBody', () => {
  it('reads an answer without a body as the empty text', async () => {
    expect(await readBody(null)).toBe('')
  })

  it('joins a character that two parts share', async () => {
    const bytes = new TextEncoder().encode('é')
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1))
        controller.enqueue(bytes.slice(1))
        controller.close()
      },
    })
    expect(await readBody(body)).toBe('é')
  })

  it('stops reading a body past the bound', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(20 * 1024 * 1024)),
      cancel: () => {
        cancelled = true
      },
    })
    const text = await readBody(body)
    expect({ text, cancelled }).toEqual({ text: null, cancelled: true })
  })
})

describe('jsonOf', () => {
  it('parses a body', () => {
    expect(jsonOf(answer(200, {}, { number: 1 }))).toEqual({ number: 1 })
  })

  it('never quotes a body that is no JSON', () => {
    expect(() => jsonOf(answer(200, {}, '<html>secret'))).toThrow("The host's answer does not hold JSON.")
  })
})

describe('failureOf', () => {
  it('names the host, the status and the call', () => {
    expect(failureOf(answer(500), FAILED).message).toBe('A host answered 500 to GET /repos/acme/app')
  })

  it('quotes a message and the messages below it', () => {
    expect(quoted({ message: 'Validation Failed', errors: [{ message: 'It exists.' }, 'And so on.'], url: 'https://docs' })).toBe(
      ': Validation Failed; It exists.; And so on.'
    )
  })

  it('quotes a message that is an object of fields', () => {
    expect(quoted({ message: { title: ["can't be blank"], count: [1] } })).toBe(": title can't be blank")
  })

  it('quotes an error in the place of a message', () => {
    expect(quoted({ error: 'insufficient_scope' })).toBe(': insufficient_scope')
  })

  it('quotes nothing that is buried deeper than an explanation is', () => {
    expect(quoted({ message: [[[[['deep']]]]] })).toBe('')
  })

  for (const body of ['', '<html>', '"text"', '["text"]', 'null', '{}']) {
    it(`quotes nothing of the body ${JSON.stringify(body)}`, () => {
      expect(quoted(body)).toBe('')
    })
  }

  it('quotes one line without control characters', () => {
    expect(quoted({ message: 'one\r\ntwo\u001b[31m‮three four' })).toBe(': one two [31m three four')
  })

  it('quotes at most 300 characters', () => {
    expect(quoted({ message: 'a'.repeat(1000) })).toBe(`: ${'a'.repeat(300)}`)
  })

  it('cuts every echo of the token out', () => {
    expect(quoted({ message: 'a-token is not a-token' })).toBe(': [token] is not [token]')
  })

  it('reads a spent limit under a 403 as a wait, by the clock of the host', () => {
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1797305260', date: 'Tue, 15 Dec 2026 01:26:40 GMT' }
    expect(failureOf(answer(403, headers), FAILED)).toMatchObject({
      kind: 'limited',
      detail: '403',
      retryAfterMs: 1797305260000 - Date.UTC(2026, 11, 15, 1, 26, 40),
    })
  })

  it('never asks for a wait below zero', () => {
    const headers = { 'ratelimit-remaining': '0', 'ratelimit-reset': '1', date: 'Tue, 15 Dec 2026 01:26:40 GMT' }
    expect(failureOf(answer(429, headers), FAILED).retryAfterMs).toBe(0)
  })

  it('leaves the wait open where the host has no clock', () => {
    expect(failureOf(answer(429, { 'x-ratelimit-reset': '1797305260' }), FAILED).retryAfterMs).toBeNull()
  })

  it('reads a 403 with calls left as a refusal', () => {
    expect(failureOf(answer(403, { 'x-ratelimit-remaining': '12' }), FAILED).kind).toBe('refused')
  })

  it("reads a 403 as a wait by the host's words where nothing else says so, and gives no end to it", () => {
    const headers = { 'x-ratelimit-remaining': '4999', 'x-ratelimit-reset': '1797305260', date: 'Tue, 15 Dec 2026 01:26:40 GMT' }
    const body = { message: 'You have exceeded a secondary rate limit.' }
    expect(failureOf(answer(403, headers, body), FAILED)).toMatchObject({ kind: 'limited', detail: '403', retryAfterMs: null })
  })

  it('reads no words as a wait on a host that has none', () => {
    const body = { message: 'You have exceeded a secondary rate limit.' }
    expect(failureOf(answer(403, {}, body), { ...FAILED, limitPhrase: null }).kind).toBe('refused')
  })

  it('reads a wait in seconds as limited whatever the status', () => {
    expect(failureOf(answer(503, { 'retry-after': '5' }), FAILED)).toMatchObject({ kind: 'limited', retryAfterMs: 5000 })
  })

  it('does not read a date as a wait', () => {
    expect(failureOf(answer(503, { 'retry-after': 'Tue, 15 Dec 2026 01:26:40 GMT' }), FAILED)).toMatchObject({
      kind: 'unavailable',
      retryAfterMs: null,
    })
  })
})
