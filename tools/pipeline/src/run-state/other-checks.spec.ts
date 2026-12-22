import type { ClosingChecksOptions, OtherCheck, ReadOptions } from './other-checks'
import { describe, expect, it } from '@hyperfrontend/testing'
import { OTHER_CHECKS_INTERVAL_MS, OTHER_CHECKS_LIMIT_MS, otherChecksPhase, otherChecksReport, settledChecks } from './other-checks'

/** Where the pages the service takes lie, in the cases. */
const RUN_PAGES = 'https://ci.example/acme/app/runs/'

/** When the list was read. */
const READ_AT = 9000

/** What the phase is made with, in the cases. */
const PHASE = { phase: 'other-checks', readAt: READ_AT, runPages: RUN_PAGES }

/**
 * A check that ended.
 *
 * @param name - What the host calls it
 * @param outcome - What it ended as
 * @param url - Its page
 * @returns The check, reported by a workflow
 */
function ended(name: string, outcome: 'success' | 'failure' | 'cancelled', url: string | null = null): OtherCheck {
  return { name, from: 'workflow', state: 'ended', outcome, url, awaited: true }
}

/**
 * A check still running.
 *
 * @param name - What the host calls it
 * @param awaited - Whether the closing job waits for it
 * @returns The check
 */
function running(name: string, awaited = true): OtherCheck {
  return { name, from: awaited ? 'scanner' : 'status', state: 'running', outcome: null, url: null, awaited }
}

/**
 * The phase the cases expect.
 *
 * @param outcome - What the checks come to
 * @param url - The page it links
 * @returns The report
 */
function phase(outcome: 'success' | 'failure' | 'cancelled', url: string | null = null): object {
  return { schema: 1, phase: 'other-checks', state: 'ended', outcome, startedAt: null, endedAt: READ_AT, url }
}

/** What a read of the cases answers: a list, or what it rejects with. */
type Answer = readonly OtherCheck[] | Error | string

/**
 * How the cases read: each read answers the next of the answers, the last one again once they ran out, and each pause moves the clock on.
 *
 * @param answers - What each read answers, in order
 * @param wait - Whether a check still running is waited for
 * @param stop - Aborts the wait
 * @returns The options, how often the list was read, the pauses taken and the lines said
 */
function reading(
  answers: readonly Answer[],
  wait = true,
  stop = new AbortController()
): { options: ReadOptions; reads: () => number; slept: number[]; said: string[] } {
  let count = 0
  let clock = 0
  const slept: number[] = []
  const said: string[] = []
  return {
    reads: () => count,
    slept,
    said,
    options: {
      read: async () => {
        const answer = answers[count < answers.length ? count : answers.length - 1] as Answer
        count += 1
        if (answer instanceof Error || typeof answer === 'string') throw answer
        return answer
      },
      wait,
      intervalMs: OTHER_CHECKS_INTERVAL_MS,
      limitMs: OTHER_CHECKS_LIMIT_MS,
      now: () => clock,
      sleep: async (ms) => {
        slept.push(ms)
        clock += ms
      },
      signal: stop.signal,
      say: (line) => void said.push(line),
    },
  }
}

describe('otherChecksReport', () => {
  it('comes to a failure where a check failed, whatever else still runs', () => {
    expect(otherChecksReport([ended('cla', 'failure'), running('scan'), ended('security', 'success')], PHASE).phase).toEqual(
      phase('failure')
    )
  })

  it('links the page of the check that failed where it alone failed and its page is one the service takes', () => {
    const checks = [ended('cla', 'failure', `${RUN_PAGES}7`), ended('security', 'success', `${RUN_PAGES}8`)]
    expect(otherChecksReport(checks, PHASE).phase).toEqual(phase('failure', `${RUN_PAGES}7`))
  })

  it('links no page where the page of the check that failed is none the service takes', () => {
    expect(otherChecksReport([ended('scan', 'failure', 'https://ci.example/acme/app/checks/7')], PHASE).phase).toEqual(phase('failure'))
  })

  it('links no page where the check that failed has none', () => {
    expect(otherChecksReport([ended('scan', 'failure')], PHASE).phase).toEqual(phase('failure'))
  })

  it('links no page where two checks failed', () => {
    const checks = [ended('cla', 'failure', `${RUN_PAGES}7`), ended('scan', 'failure', `${RUN_PAGES}8`)]
    expect(otherChecksReport(checks, PHASE).phase).toEqual(phase('failure'))
  })

  it('states no phase while a check still runs and none failed', () => {
    expect(otherChecksReport([ended('security', 'success'), running('license/cla', false)], PHASE).phase).toBeNull()
  })

  it('comes to a cancellation where a check was cancelled and every other one succeeded', () => {
    expect(otherChecksReport([ended('security', 'success'), ended('deploy', 'cancelled')], PHASE).phase).toEqual(phase('cancelled'))
  })

  it('comes to a success where every check succeeded', () => {
    expect(otherChecksReport([ended('security', 'success'), ended('deploy', 'success')], PHASE).phase).toEqual(phase('success'))
  })

  it('states no phase for a commit nothing else is reported on', () => {
    expect(otherChecksReport([], PHASE)).toEqual({
      phase: null,
      lines: ['other checks: 0 on the commit, 0 failed, 0 still running; no phase is reported'],
    })
  })

  it('prints a line for each check that failed, one for each still running, and what they come to', () => {
    const checks = [ended('cla', 'failure', `${RUN_PAGES}7`), ended('security', 'success'), running('scan'), ended('CodeQL', 'failure')]
    expect(otherChecksReport(checks, PHASE).lines).toEqual([
      `other check failed: cla (workflow) ${RUN_PAGES}7`,
      'other check failed: CodeQL (workflow)',
      'other check still running: scan (scanner)',
      'other checks: 4 on the commit, 2 failed, 1 still running; the phase other-checks ended failure',
    ])
  })

  it('says that no phase is reported while a check still runs', () => {
    expect(otherChecksReport([running('license/cla', false)], PHASE).lines).toEqual([
      'other check still running: license/cla (status)',
      'other checks: 1 on the commit, 0 failed, 1 still running; no phase is reported',
    ])
  })
})

describe('settledChecks', () => {
  it('reads once where it is not told to wait, whatever still runs', async () => {
    const { options, reads, slept } = reading([[running('scan')]], false)
    const checks = await settledChecks(options)
    expect({ checks, reads: reads(), slept }).toEqual({ checks: [running('scan')], reads: 1, slept: [] })
  })

  it('reads once where nothing it waits for still runs: a mark someone may leave open holds no wait', async () => {
    const { options, reads, slept } = reading([[ended('security', 'success'), running('license/cla', false)]])
    await settledChecks(options)
    expect({ reads: reads(), slept }).toEqual({ reads: 1, slept: [] })
  })

  it('reads again after each pause while a check runs, and once more after the first read that found none', async () => {
    const { options, reads, slept } = reading([
      [running('scan')],
      [running('scan')],
      [ended('scan', 'success')],
      [ended('scan', 'failure')],
    ])
    const checks = await settledChecks(options)
    expect({ checks, reads: reads(), slept }).toEqual({ checks: [ended('scan', 'failure')], reads: 4, slept: [20_000, 20_000, 20_000] })
  })

  it('goes on reading where the read after a quiet one finds a check filed since', async () => {
    const quiet = [ended('security', 'success')]
    const { options, reads } = reading([
      [running('security')],
      quiet,
      [...quiet, running('CodeQL')],
      [...quiet, ended('CodeQL', 'failure')],
    ])
    const checks = await settledChecks(options)
    expect({ checks, reads: reads() }).toEqual({ checks: [...quiet, ended('CodeQL', 'failure')], reads: 5 })
  })

  it('stops reading ten minutes after the first read and answers the list as last read', async () => {
    const { options, reads, slept } = reading([[running('scan')]])
    const checks = await settledChecks(options)
    expect({ checks, reads: reads(), waited: slept.reduce((sum, ms) => sum + ms, 0) }).toEqual({
      checks: [running('scan')],
      reads: 31,
      waited: 600_000,
    })
  })

  it('counts a later read that fails as one that found a check running, and reads again', async () => {
    const quiet = [ended('scan', 'success')]
    const { options, reads } = reading([[running('scan')], quiet, new Error('GET answered 502'), quiet])
    const checks = await settledChecks(options)
    expect({ checks, reads: reads() }).toEqual({ checks: quiet, reads: 5 })
  })

  it('ends the wait once the job is told to stop, without another read', async () => {
    const stop = new AbortController()
    const { options, reads } = reading([[running('scan')], [ended('scan', 'success')]], true, stop)
    const checks = await settledChecks({ ...options, sleep: async () => stop.abort() })
    expect({ checks, reads: reads() }).toEqual({ checks: [running('scan')], reads: 1 })
  })

  it('says once which checks it waits for, and for how long at most', async () => {
    const { options, said } = reading([
      [running('scan'), running('license/cla', false), ended('security', 'success')],
      [ended('scan', 'success')],
    ])
    await settledChecks(options)
    expect(said).toEqual(['other checks: waiting up to 10 min for scan (scanner)'])
  })

  it('rejects with what the first read rejected with', async () => {
    await expect(settledChecks(reading([new Error('GET answered 403')]).options)).rejects.toThrow('GET answered 403')
  })
})

describe('otherChecksPhase', () => {
  /**
   * The options of the closing job, in the cases.
   *
   * @param answers - What each read answers, in order
   * @returns The options, the lines said and the notices written
   */
  function closing(answers: readonly Answer[]): { options: ClosingChecksOptions; said: string[]; noticed: string[] } {
    const { options, said } = reading(answers)
    const noticed: string[] = []
    return {
      said,
      noticed,
      options: { ...options, phase: 'other-checks', runPages: RUN_PAGES, notice: (message) => void noticed.push(message) },
    }
  }

  it('answers the phase the checks come to, stamped with the clock after the last read', async () => {
    const { options } = closing([[running('scan')], [ended('scan', 'success')]])
    expect(await otherChecksPhase(options)).toEqual({ ...phase('success'), endedAt: 40_000 })
  })

  it('prints what it waits for and what it found', async () => {
    const { options, said } = closing([[running('scan')], [ended('scan', 'failure')]])
    await otherChecksPhase(options)
    expect(said).toEqual([
      'other checks: waiting up to 10 min for scan (scanner)',
      'other check failed: scan (workflow)',
      'other checks: 1 on the commit, 1 failed, 0 still running; the phase other-checks ended failure',
    ])
  })

  it('answers no phase and writes a notice where the host does not hand the list over', async () => {
    const { options, noticed } = closing([new Error('GET https://ci.example/checks answered 403')])
    const answered = await otherChecksPhase(options)
    expect({ answered, noticed }).toEqual({
      answered: null,
      noticed: ["the commit's other checks could not be read: GET https://ci.example/checks answered 403"],
    })
  })

  it('writes the notice with whatever the read rejected with', async () => {
    const { options, noticed } = closing(['no network'])
    await otherChecksPhase(options)
    expect(noticed).toEqual(["the commit's other checks could not be read: no network"])
  })
})
