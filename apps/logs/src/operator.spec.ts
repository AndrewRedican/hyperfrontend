import type { Running } from './__test-utils__/run'
import type { OperatorDeps } from './operator'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { KEYS, NOW, runLogs, SETTINGS } from './__test-utils__/run'
import { runOperator } from './operator'

const MINUTE = 60000
const HOUR = 3600000

/** The operator's key, as the process environment holds it. */
const KEYED = { LOGS_KEY_OPERATOR: KEYS.operator }

/** What one run of the command did. */
interface Ran {
  /** Its exit code. */
  readonly code: number
  /** The lines it wrote. */
  readonly lines: readonly string[]
}

/**
 * Runs the command against a log service, or a stand-in for one.
 *
 * @param argv - The arguments after `operator`.
 * @param overrides - What the run changes: the environment, the settings or the transport.
 * @returns The exit code and the lines.
 */
const operate = async (argv: readonly string[], overrides: Partial<OperatorDeps>): Promise<Ran> => {
  const lines: string[] = []
  const code = await runOperator(argv, {
    settings: SETTINGS,
    env: KEYED,
    now: () => NOW,
    fetch: (url, call) => fetch(url, call),
    write: (line) => lines.push(line),
    ...overrides,
  })
  return { code, lines }
}

describe('runOperator: mistakes', () => {
  it.each([
    ['settings that name no operator', ['sources'], { settings: { ...SETTINGS, callers: [] } }, 'the settings name no operator'],
    ["an environment without the operator's key", ['sources'], { env: {} }, "the operator's key is not in LOGS_KEY_OPERATOR"],
    ['an empty key', ['sources'], { env: { LOGS_KEY_OPERATOR: '' } }, "the operator's key is not in LOGS_KEY_OPERATOR"],
    ['a run without a command', [], {}, 'no command was given'],
    ['an unknown command', ['tail'], {}, '"tail" is no command'],
    ['a command every object has', ['constructor'], {}, '"constructor" is no command'],
    ['an option the command does not take', ['query', '--sevice', 'shield'], {}, '"--sevice" is no option of this command'],
    ['an option of another command', ['sources', '--since', '1h'], {}, '"--since" is no option of this command'],
    ['a word that is no option', ['query', 'status=5'], {}, '"status=5" is no option of this command'],
    ['a time that does not read', ['query', '--since', 'yesterday'], {}, '"yesterday" is no value of --since'],
    ['a limit that does not read', ['query', '--limit', 'all'], {}, '"all" is no value of --limit'],
    ['a limit past 2,000', ['query', '--limit', '2001'], {}, '"2001" is no value of --limit'],
    ['an option without its value', ['query', '--contains'], {}, '"" is no value of --contains'],
  ])('refuses %s', async (_name, argv, overrides, line) => {
    const ran = await operate(argv, overrides)
    expect({ code: ran.code, lines: ran.lines.slice(0, 2) }).toEqual({ code: 64, lines: [line, 'usage: operator <command>'] })
  })

  it('writes a mistake so that it cannot act on the terminal', async () => {
    expect((await operate(['\u001b[2J'], {})).lines[0]).toBe('"\\u{1b}[2J" is no command')
  })
})

describe('runOperator: a service that does not answer', () => {
  it.each([
    ['an error', new Error('connect ECONNREFUSED'), 'connect ECONNREFUSED'],
    ['something else', 'down', 'down'],
  ])('says it could not be reached when the call fails with %s', async (_name, thrown, reason) => {
    expect(await operate(['sources'], { fetch: async () => Promise.reject(thrown) })).toEqual({
      code: 1,
      lines: [`the log service could not be reached: ${reason}`],
    })
  })

  it('passes on an answer without a body', async () => {
    expect(await operate(['sources'], { fetch: async () => new Response(null, { status: 503 }) })).toEqual({
      code: 1,
      lines: ['the log service answered 503: {"message":""}'],
    })
  })

  it('calls port 8080 when the environment names none', async () => {
    const urls: string[] = []
    const recording = async (url: string): Promise<Response> => {
      urls.push(url)
      return new Response(null, { status: 503 })
    }
    await operate(['query', '--since', '1h', '--until', '30m', '--service', 'shield', '--contains', 'status=5 a&b', '--limit', '20'], {
      fetch: recording,
    })
    expect(urls).toEqual([
      `http://127.0.0.1:8080/v1/lines?since=${NOW - HOUR}&until=${NOW - 30 * MINUTE}&service=shield&contains=status%3D5+a%26b&limit=20`,
    ])
  })
})

describe('runOperator: against a log service', () => {
  let logs: Running
  let env: Record<string, string>

  before(async () => {
    logs = await runLogs()
    env = { ...KEYED, PORT: new URL(logs.origin).port }
    await logs.stores.lines.append('statistics', [
      { at: NOW - 2 * HOUR, line: 'started port=8080' },
      { at: NOW - 30 * MINUTE, line: 'request path=\u001b]0;owned\u0007 status=500' },
      { at: NOW - MINUTE, line: 'stopped' },
    ])
  })

  after(async () => {
    await logs.stop()
  })

  it('prints the lines that match with their time and their service, and how many', async () => {
    expect(await operate(['query', '--contains', 'sto'], { env })).toEqual({
      code: 0,
      lines: ['2026-12-06T23:59:00.000Z statistics stopped', '1 shown'],
    })
  })

  it('writes what a stored line would do to the terminal instead of doing it', async () => {
    expect((await operate(['query', '--contains', 'status=5'], { env })).lines[0]).toBe(
      '2026-12-06T23:30:00.000Z statistics request path=\\u{1b}]0;owned\\u{7} status=500'
    )
  })

  it('reads only the time it is asked for', async () => {
    const { lines } = await operate(['query', '--since', '3h', '--until', '1h'], { env })
    expect(lines).toEqual(['2026-12-06T22:00:00.000Z statistics started port=8080', '1 shown'])
  })

  it('prints what is held of each writer, and which writer it holds nothing of', async () => {
    expect(await operate(['sources'], { env })).toEqual({
      code: 0,
      lines: ['statistics: 3 lines, 2026-12-06T22:00:00.000Z to 2026-12-06T23:59:00.000Z', 'shield: nothing held'],
    })
  })

  it.each([['query'], ['sources']])('passes on a refusal of %s', async (name) => {
    const refused = { ...env, LOGS_KEY_OPERATOR: 'a-key-the-service-does-not-know-of-32-chars' }
    const ran = await operate([name], { env: refused })
    expect({ code: ran.code, line: ran.lines[0] }).toEqual({ code: 1, line: expect.stringMatching(/^the log service answered 401: /) })
  })
})
