import type { LogLevel } from '@hyperfrontend/logging'
import type { TurnEvent, TurnOutcome } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asLogLevel, worthALine } from './log-level'

/** Every level, from the one that writes nothing to the one that writes everything. */
const LEVELS: LogLevel[] = ['none', 'error', 'warn', 'log', 'info', 'debug']

/**
 * The event of a collection, as the schedule reports it.
 *
 * @param outcome - How the turn ended
 * @param result - What the collection annotated as its result, when it completed
 * @returns The event
 */
function turnOf(outcome: TurnOutcome, result?: string): TurnEvent {
  return {
    type: 'turn',
    schedule: 'collect',
    outcome,
    durationMs: 12,
    failures: 0,
    sinceCompletionMs: null,
    annotations: result === undefined ? {} : { result },
  }
}

describe('asLogLevel', () => {
  it.each(['none', 'error', 'warn', 'log', 'info', 'debug'])('reads the level %s', (level) => {
    expect(asLogLevel().read(level)).toBe(level)
  })

  it('refuses a word that is no level', () => {
    expect(asLogLevel().read('verbose')).toBeUndefined()
  })

  it('says what it expects and that it holds no secret', () => {
    expect({ expected: asLogLevel().expected, secret: asLogLevel().secret }).toEqual({
      expected: 'one of none, error, warn, log, info and debug',
      secret: false,
    })
  })
})

describe('worthALine', () => {
  it.each([
    ['a collection that failed', turnOf('failed'), ['error', 'warn', 'log', 'info', 'debug']],
    ['a collection that ran out of time', turnOf('timed-out'), ['error', 'warn', 'log', 'info', 'debug']],
    ['a collection that brought something new', turnOf('completed', 'collected'), ['log', 'info', 'debug']],
    ['a collection that found nothing new', turnOf('completed', 'unchanged'), ['info', 'debug']],
    ['a collection a stop cut short', turnOf('stopped'), ['log', 'info', 'debug']],
    ['a collection that found nothing new and did not complete', turnOf('stopped', 'unchanged'), ['log', 'info', 'debug']],
  ])('writes %s at these levels and at no other', (_name, event, levels) => {
    expect(LEVELS.filter((level) => worthALine(event, level))).toEqual(levels)
  })
})
