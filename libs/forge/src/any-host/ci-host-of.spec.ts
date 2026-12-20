import type { CiHostOptions } from '../ci-host'
import { describe, expect, it } from '@hyperfrontend/testing'
import { memoryFiles } from '../rest/__test-utils__/ci'
import { FORGEJO_PUSH } from '../rest/__test-utils__/recorded/ci-forgejo'
import { GITHUB_CHANGE, GITHUB_PUSH } from '../rest/__test-utils__/recorded/ci-github'
import { GITLAB_PUSH } from '../rest/__test-utils__/recorded/ci-gitlab'
import { ciHostOf } from './ci-host-of'

// how: The run id of the host ciHostOf answers, or its reason.
function answerOf(variables: Readonly<Record<string, string | undefined>>): string {
  const { value, reason } = ciHostOf(variables, { files: memoryFiles() })
  return value === null ? reason : value.run.id
}

describe('ciHostOf', () => {
  it('reads a Forgejo Actions job with Forgejo, though it sets GitHub variables too', () => {
    expect(answerOf(FORGEJO_PUSH)).toBe('9001')
  })

  it('reads a GitLab CI job with GitLab', () => {
    expect(answerOf(GITLAB_PUSH)).toBe('1500000001')
  })

  it('reads a GitHub Actions job with GitHub', () => {
    expect(answerOf(GITHUB_PUSH)).toBe('42')
  })

  it('answers why there is no host outside a job of the three', () => {
    expect(answerOf({ CI: 'true' })).toBe('not a job of GitHub Actions, GitLab CI or Forgejo Actions')
  })

  it("passes on GitHub's reason for a Gitea Actions job", () => {
    expect(answerOf({ ...GITHUB_PUSH, GITEA_ACTIONS: 'true' })).toBe(
      'a Gitea Actions job, or a Forgejo Actions job on a runner before v7, which no adapter of this package reads'
    )
  })

  it('passes on the reason of an adapter that claims a job it cannot read', () => {
    expect(answerOf(GITHUB_CHANGE)).toBe("the pull request's event could not be read")
  })

  it('throws for a bad option before any host is asked', () => {
    expect(() => ciHostOf({}, { files: memoryFiles(), colour: 'blue' } as unknown as CiHostOptions)).toThrow(
      'Invalid CI host options:\n  - "colour" is no option.'
    )
  })
})
