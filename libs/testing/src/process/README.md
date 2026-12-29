# process

Stand-ins for a process's terminal, standard streams and child processes, for testing command-line tools and interactive prompts.

## Usage

### Interactive prompts

[`createTtyInput`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-createTtyInput) returns a stdin that reports itself as a terminal and accepts raw mode. [`createCapturedOutput`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-createCapturedOutput) returns a stdout that keeps what it was given. [`Keys`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-Keys) holds the byte sequences a terminal sends for Enter, the arrows, Ctrl+C and the other keys prompts react to:

```typescript
import { expect, it } from '@hyperfrontend/testing'
import { Keys, createCapturedOutput, createTtyInput } from '@hyperfrontend/testing/process'
import { askName } from './ask-name'

it('answers with what was typed', async () => {
  const input = createTtyInput()
  const output = createCapturedOutput({ tty: true, columns: 60 })
  const answer = askName({ input, output })

  await input.sendKeys('a', 'd', 'a', Keys.Enter)

  expect(await answer).toBe('ada')
})
```

Keys arrive one per turn of the event loop, so the prompt redraws after each. Keys sent before anything listens are buffered, and [`paste`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-TtyInput) sends bracketed-paste text. The captured output reports a size, which [`resize`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-CapturedOutput) changes, and no colour by default, so colour-aware code writes plain text.

### Standard streams

[`captureStdio`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-captureStdio) records what the process writes to stdout and stderr, console output included, and silences the real streams unless asked to pass writes through. It is a spy, so [`jest.restoreAllMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) ends it. It lets through the results a spec file reports to `node --test` on the same stdout, so holding it across an `await` never drops a test from the report.

Code that takes its streams as arguments needs no capture: hand it a [`createCapturedOutput`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-createCapturedOutput), or read a `PassThrough` with [`readAll`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-readAll).

### Child processes

[`createFakeChildProcess`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-createFakeChildProcess) is what a mocked [`spawn`](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options) or [`fork`](https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options) returns. The test writes its output and decides how it ends:

```typescript
import { spawn } from 'node:child_process'
import { expect, it, jest } from '@hyperfrontend/testing'
import { createFakeChildProcess } from '@hyperfrontend/testing/process'
import { runWorker } from './run-worker'

jest.mock('node:child_process', () => ({ spawn: jest.fn() }))

it('resolves with what the worker printed', async () => {
  const child = createFakeChildProcess()
  jest.mocked(spawn).mockReturnValue(child as never)

  const result = runWorker()
  child.writeStdout('{"ok":true}\n')
  child.exit(0)

  expect(await result).toEqual({ ok: true })
})
```

| Call                                     | Effect                                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `exit(code, signal)`                     | Ends stdout and stderr, emits the exit event, then the close event on the next turn of the event loop |
| `kill(signal)`                           | Marks the child killed and exits it with the signal; reports false once it has exited                 |
| `fail(error)`                            | Emits the error event, as a child that could not start does                                           |
| `writeStdout(text)`, `writeStderr(text)` | Writes to the child's output streams                                                                  |

[`kill`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-FakeChildProcess-prop-kill) is a mock function, so a test can assert on the signals sent. For a mocked [`spawnSync`](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options), [`spawnSyncResult`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-spawnSyncResult) builds the full result from only the fields that differ from a clean, silent exit.

### Ending a real child

Windows has no signals to deliver: it ends the child outright, so a clean stop looks different there. [`sendSignal`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-sendSignal) sends the signal and resolves with how the child exited, and [`cleanSignalExit`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-cleanSignalExit) is what a clean stop looks like on the running platform. One assertion then holds everywhere:

```typescript
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, it } from '@hyperfrontend/testing'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'

it('stops on SIGINT', async () => {
  const child = spawn(process.execPath, ['server.js'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await once(child.stdout, 'data')

  expect(await sendSignal(child, 'SIGINT')).toEqual(cleanSignalExit('SIGINT'))
})
```

Both accept a [`createFakeChildProcess`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-createFakeChildProcess) stand-in as readily as a real child.

### Starting npm on every platform

`npm`, `npx`, `pnpm` and `yarn` are `.cmd` shims on Windows, which Node starts only through a shell. [`shimCommand`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-shimCommand) returns the program, arguments and [`shell`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-ShimCommand-prop-shell) option for the running platform. On Windows, every argument is quoted by [`quoteForCmd`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-quoteForCmd), so a path with a space or an ampersand reaches npm intact.

```typescript
import { execFileSync } from 'node:child_process'
import { shimCommand } from '@hyperfrontend/testing/process'

const npm = shimCommand('npm', ['install', '--no-save', tarballPath])
execFileSync(npm.file, npm.args, { cwd: scratch.path, shell: npm.shell })
```
