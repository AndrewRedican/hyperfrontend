import { testRule } from '@hyperfrontend/linter/testing'
import rule from './no-elapsed-time-ceiling.ts'

const message =
  'A ceiling on real elapsed time written as a number fails on a loaded machine: compare against the deadline the code under test was given, by name, or assert the outcome and leave a hang to the time limit.'

/**
 * Wraps statements in an async test body, one per line.
 *
 * @param statements - Source lines placed inside the test callback
 * @returns The spec text
 */
const body = (...statements: string[]): string => `it('runs', async () => {\n${statements.map((s) => `  ${s}\n`).join('')}})\n`

/**
 * The error a case's text gives at the nth occurrence of a single-line span.
 *
 * @param text - The case's text
 * @param span - The reported text
 * @param occurrence - Which occurrence, counting from 1
 * @returns The expected error
 */
const at = (
  text: string,
  span: string,
  occurrence = 1
): { message: string; line: number; column: number; endLine: number; endColumn: number } => {
  let offset = -1
  for (let n = 0; n < occurrence; n += 1) offset = text.indexOf(span, offset + 1)
  const before = text.slice(0, offset).split(/\r?\n/)
  const line = before.length
  const column = (before[line - 1] as string).length + 1
  return { message, line, column, endLine: line, endColumn: column + span.length }
}

const STARTED = 'const started = Date.now()'
const DIRECT = 'expect(Date.now() - started).toBeLessThan(50)'
const WITHIN = 'Date.now() - started < 5000'

const direct = body(STARTED, 'await work()', DIRECT)
const failed = body('const before = Date.now()', 'const waited = (await called.promise) - before', 'expect(waited).toBeLessThan(50)')
const performanceClock = body(
  'const started = performance.now()',
  'parse(text)',
  'expect(performance.now() - started).toBeLessThanOrEqual(1000)'
)
const copiedClock = body('const started = dateNow()', 'await work()', 'expect(dateNow() - started).toBeLessThan(200)')
const folded = body(STARTED, 'await ended', `expect({ within: ${WITHIN}, events }).toEqual({ within: true, events: [] })`)
const reversed = body(STARTED, 'const elapsed = Date.now() - started', 'expect(100 >= elapsed).toBe(true)')
const assigned = body('let started', 'started = Date.now()', 'const finished = await run()', 'expect(finished - started).toBeLessThan(50)')
const modified = body(STARTED, 'await expect(Date.now() - started).resolves.toBeLessThan(50)')
const twice = body(STARTED, DIRECT, 'await more()', DIRECT)

testRule(rule, {
  valid: [
    {
      name: 'a ceiling that is the deadline the code under test was given, by name',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'await schedule.close()', 'expect(Date.now() - started).toBeLessThan(EVERY_MS)'),
    },
    {
      name: 'a ceiling read off an object',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'await ended', 'expect(Date.now() - started).toBeLessThanOrEqual(options.graceMs)'),
    },
    {
      name: 'a floor on elapsed time',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'await sleep(50)', 'expect(Date.now() - started).toBeGreaterThanOrEqual(50)'),
    },
    {
      name: 'a negated ceiling, which is a floor',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'await sleep(50)', 'expect(Date.now() - started).not.toBeLessThan(50)'),
    },
    {
      name: 'a floor written as a comparison inside expect, with the number on either side',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'await sleep(50)', 'expect([Date.now() - started > 40, 40 < Date.now() - started]).toEqual([true, true])'),
    },
    {
      name: 'a ceiling on a number that is not time',
      path: '/root/a.spec.ts',
      text: body('expect(calls.length).toBeLessThan(5)', 'expect(total - used).toBeLessThan(5)'),
    },
    {
      name: 'a clock the spec was handed',
      path: '/root/a.spec.ts',
      text: body('const started = clock.now()', 'await clock.run(100)', 'expect(clock.now() - started).toBeLessThan(150)'),
    },
    {
      name: 'a clock read the rule does not know: a nested object, a computed member, another Date function, a call of a call',
      path: '/root/a.spec.ts',
      text: body(
        'expect(clocks.wall.now() - base).toBeLessThan(5)',
        "expect(Date['now']() - base).toBeLessThan(5)",
        'expect(Date.parse(text) - base).toBeLessThan(5)',
        'expect(make()() - base).toBeLessThan(5)'
      ),
    },
    {
      name: 'a file that installs a fake clock',
      path: '/root/a.spec.ts',
      text: body('jest.useFakeTimers()', STARTED, 'jest.advanceTimersByTime(40)', DIRECT),
    },
    {
      name: 'a deadline in a polling loop, outside any expect',
      path: '/root/__test-utils__/poll.ts',
      text: body(STARTED, `while (${WITHIN}) await step()`),
    },
    {
      name: 'a ceiling matcher that does not start at expect, or is reached through a computed member',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'check(Date.now() - started).toBeLessThan(50)', "expect(Date.now() - started)['resolves'].toBeLessThan(50)"),
    },
    {
      name: 'a ceiling matcher called without a number, and a computed matcher',
      path: '/root/a.spec.ts',
      text: body(STARTED, 'expect(Date.now() - started).toBeLessThan()', "expect(Date.now() - started)['toBeLessThan'](50)"),
    },
    {
      name: 'a value the file never declares, a parameter, and a variable given something other than a difference',
      path: '/root/a.spec.ts',
      text: body(
        'expect(elapsed).toBeLessThan(50)',
        'const check = (waited) => expect(waited).toBeLessThan(50)',
        'const measured = measure()',
        'expect(measured).toBeLessThan(50)'
      ),
    },
    {
      name: 'a difference of values no clock gave',
      path: '/root/a.spec.ts',
      text: body('const first = read()', 'const second = read()', 'expect(second - first).toBeLessThan(50)'),
    },
  ],
  invalid: [
    {
      name: 'reports a number as the ceiling of a difference with a clock read',
      path: '/root/a.spec.ts',
      text: direct,
      errors: [at(direct, DIRECT)],
    },
    {
      name: 'reports the ceiling on a variable given a difference with a clock reading',
      path: '/root/a.spec.ts',
      text: failed,
      errors: [at(failed, 'expect(waited).toBeLessThan(50)')],
    },
    {
      name: 'reports a ceiling on the performance clock',
      path: '/root/a.spec.ts',
      text: performanceClock,
      errors: [at(performanceClock, 'expect(performance.now() - started).toBeLessThanOrEqual(1000)')],
    },
    {
      name: "reports a ceiling on the workspace's copy of Date.now",
      path: '/root/a.spec.ts',
      text: copiedClock,
      errors: [at(copiedClock, 'expect(dateNow() - started).toBeLessThan(200)')],
    },
    {
      name: 'reports a ceiling written as a comparison inside the argument of expect',
      path: '/root/a.spec.ts',
      text: folded,
      errors: [at(folded, WITHIN)],
    },
    {
      name: 'reports a ceiling written with the number on the left',
      path: '/root/a.spec.ts',
      text: reversed,
      errors: [at(reversed, '100 >= elapsed')],
    },
    {
      name: 'reports a ceiling on a reading assigned after its declaration',
      path: '/root/a.spec.ts',
      text: assigned,
      errors: [at(assigned, 'expect(finished - started).toBeLessThan(50)')],
    },
    {
      name: 'reports a ceiling reached through a modifier',
      path: '/root/a.spec.ts',
      text: modified,
      errors: [at(modified, 'expect(Date.now() - started).resolves.toBeLessThan(50)')],
    },
    {
      name: 'reports every ceiling of a file, in order',
      path: '/root/a.spec.ts',
      text: twice,
      errors: [at(twice, DIRECT, 1), at(twice, DIRECT, 2)],
    },
  ],
})
