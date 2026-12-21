import { after as afterAll } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createRunnerWorkspace } from './__test-utils__/workspace'
import { handedOnWarning, overridesReach } from './reach'

const workspace = createRunnerWorkspace()
afterAll(() => workspace.remove())

describe('overridesReach', () => {
  it('reads nothing of the workspace when no option is given', () => {
    expect(overridesReach('/no-workspace', ['lib-alpha:build'], [])).toEqual([])
  })

  it('passes options the executor declares, and names no task', () => {
    expect(overridesReach(workspace.path, ['lib-alpha:build'], ['--mode=fast', '--verbose'])).toEqual([])
  })

  it('names the tasks that run commands and receive an option they hand on', () => {
    expect(overridesReach(workspace.path, ['workspace:lint', 'lib-alpha:audit'], ['--fix'])).toEqual(['workspace:lint', 'lib-alpha:audit'])
  })

  it('names no task that runs commands when every option sets the target itself', () => {
    expect(overridesReach(workspace.path, ['lib-alpha:audit'], ['--cwd=libs', '--parallel=false'])).toEqual([])
  })

  it('refuses an option an executor does not declare, naming every task that cannot take it, and starts nothing', () => {
    expect(() => overridesReach(workspace.path, ['workspace:lint', 'lib-alpha:build', 'lib-alpha:check'], ['--dry-run'])).toThrow(
      'lib-alpha:build takes no --dry-run: its executor @fixture/tooling:build declares no such option; ' +
        'lib-alpha:check takes no --dry-run: its executor @fixture/tooling:check declares no such option; no task was started'
    )
  })

  it('reads the schema of an executor once for every task that runs it', () => {
    expect(() => overridesReach(workspace.path, ['lib-alpha:build', 'demo-one:build'], ['--fix'])).toThrow(
      'lib-alpha:build takes no --fix: its executor @fixture/tooling:build declares no such option; ' +
        'demo-one:build takes no --fix: its executor @fixture/tooling:build declares no such option; no task was started'
    )
  })

  it('refuses a value that does not read as the type the executor declares', () => {
    expect(() => overridesReach(workspace.path, ['lib-alpha:build'], ['--verbose=maybe'])).toThrow(
      '--verbose takes true or false, got maybe'
    )
  })

  it('reads a workspace whose hf.json does not parse as one without defaults', () => {
    const unreadable = createRunnerWorkspace({ 'hf.json': 'not json' })
    try {
      expect(overridesReach(unreadable.path, ['lib-alpha:greet'], ['--loud'])).toEqual([])
    } finally {
      unreadable.remove()
    }
  })
})

describe('handedOnWarning', () => {
  it('names one option and one task in the singular', () => {
    expect(handedOnWarning(['--fix'], ['lib-a:lint'])).toBe(
      'warning: --fix is handed as written to the commands of 1 task, which may not take it: lib-a:lint'
    )
  })

  it('names the options handed on and every task in the plural, leaving out the options that set the target', () => {
    expect(handedOnWarning(['--dry-run', '--cwd=libs', '--reporter=dot', '--dry-run'], ['lib-a:lint', 'lib-b:lint'])).toBe(
      'warning: --dry-run, --reporter are handed as written to the commands of 2 tasks, which may not take them: lib-a:lint, lib-b:lint'
    )
  })
})
