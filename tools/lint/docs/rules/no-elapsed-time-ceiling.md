# no-elapsed-time-ceiling

Do not put a ceiling of your own, written as a number, on real elapsed time in a spec.

## Rule Details

How long something took is a fact about the machine, not about the code under test. A spec that
reads the clock before and after and expects the difference to be under 50 or 100 milliseconds
passes on an idle laptop and fails on a CI runner busy with other jobs: a timer of 0 ms was once
served 54 ms late there, and the case that expected it within 50 failed with nothing wrong in the
code. No margin written as a number is safe, because nothing bounds how late a loaded machine is.

The rule reports, in a spec or a module that supports one, a ceiling on a difference that has a
real clock reading on either side:

- a real clock reading is `Date.now()`, `performance.now()` or `dateNow()`, or a variable that one
  of them initialised or was later assigned to;
- the ceiling is `toBeLessThan` or `toBeLessThanOrEqual` on `expect(…)`, through any modifier
  except `.not`, given a number literal, where the argument of `expect` is the difference or a
  variable given it;
- or it is `<`, `<=`, `>` or `>=` between the difference and a number literal, anywhere inside the
  argument of `expect`.

These are left alone:

- a ceiling that is a name or a member, such as `toBeLessThan(EVERY_MS)` or
  `toBeLessThanOrEqual(options.graceMs)`: the deadline the code under test was given is the one
  bound that says something about the code;
- a floor (`toBeGreaterThan`, a negated ceiling, the number on the smaller side): waiting at least
  as long as asked does not depend on load;
- a comparison outside `expect`, such as the deadline of a polling loop;
- a clock the spec was handed, such as `clock.now()`;
- a file that calls `useFakeTimers`, where the clock moves only when the spec moves it.

A value that reaches the assertion through an object property or a helper's return is not followed.
The rule does not fix: what replaces the ceiling depends on what the case is there to show.

### What to write instead

- **The code has a deadline of its own.** Compare against it by name. A schedule whose first turn
  is on a timer of 0 ms and whose next is one interval later is told apart by the interval, not by
  50 ms.
- **The case guards against a hang or a blow-up** (catastrophic backtracking, an exponential
  retry). Assert the outcome and drop the clock. Code that hangs never returns, so the spec file
  ends at its `fileTimeout`, which names the test that was running.
- **The case shows that something was cut short.** Assert the event that says so (the status
  sent, the line reported), not how soon it came.

### Why?

- **Fewer false failures.** A red run for a case that measured the runner costs a rerun, and on
  the main branch it holds back every publish.
- **A bound that means something.** A named deadline fails only when the code misses its own
  promise.

## Options

None.

## Examples

### ❌ Incorrect

```typescript
it('runs on the system clock when it is given none', async () => {
  const called = createDeferred<number>()
  const before = Date.now()
  const turn = () => called.resolve(Date.now())
  const schedule = startSchedule({ name: 'work', everyMs: E, turn })
  const waited = (await called.promise) - before
  await schedule.close()
  expect(waited).toBeLessThan(50)
})
```

**Error**: `A ceiling on real elapsed time written as a number fails on a loaded machine: compare against the deadline the code under test was given, by name, or assert the outcome and leave a hang to the time limit.`

```typescript
it('resists catastrophic backtracking', () => {
  const start = Date.now()
  matchGlobPattern('a'.repeat(50) + '/file.ts', '*'.repeat(50) + '/*.ts')
  expect(Date.now() - start).toBeLessThan(100)
})
```

### ✅ Correct

```typescript
it('runs on the system clock when it is given none', async () => {
  const called = createDeferred<number>()
  const before = Date.now()
  const turn = () => called.resolve(Date.now())
  const schedule = startSchedule({ name: 'work', everyMs: E, turn })
  const waited = (await called.promise) - before
  await schedule.close()
  expect(waited).toBeLessThan(E)
})
```

```typescript
it('resists catastrophic backtracking', () => {
  expect(matchGlobPattern('a'.repeat(50) + '/file.ts', '*'.repeat(50) + '/*.ts')).toBe(true)
})
```

## Configuration

Enabled from `lint.base.config.ts` for specs, `__test-utils__` modules and the package e2e suites'
`support` modules:

```js
{
  files: ['**/*.spec.{ts,tsx,mts,cts}', '**/__test-utils__/**/*.{ts,tsx,mts,cts}', 'apps/package-e2e/*/src/support/**/*.ts'],
  rules: {
    'workspace/no-elapsed-time-ceiling': 'error',
  },
}
```

## Related Rules

- [no-sleep-before-call-assertion](./no-sleep-before-call-assertion.md): the other way a spec
  depends on machine speed, a fixed wait before asserting a call
- [test-config-file-timeout](./test-config-file-timeout.md): the limit that ends a spec file whose
  code never returns
