import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitClient } from './git-client'
import { EXECUTABLE_SUFFIX, gitHttpBackend, gitRemote } from './git-remote'

describe('the Git remote of the specs', () => {
  const temp = useTempDir()

  it("finds Git's own HTTP server program beside Git's other programs", () => {
    expect(gitHttpBackend(EXECUTABLE_SUFFIX).endsWith(`git-http-backend${EXECUTABLE_SUFFIX}`)).toBe(true)
  })

  it('fails with an error that says what is missing and where it looked, for a Git without that program', () => {
    expect(() => gitHttpBackend('.absent')).toThrow(
      /needs Git's own HTTP server program, and there is none at .*git-http-backend\.absent\./
    )
  })

  it('refuses to start without that program, so no spec that needs a remote is skipped', async () => {
    await expect(gitRemote({ root: temp.resolve('remote'), suffix: '.absent' })).rejects.toThrow(/install a Git that includes it/)
  })

  it('serves a clone of a bare repository of its directory', async () => {
    const remote = await gitRemote({ root: temp.resolve('remote') })
    const client = gitClient(temp.mkdir('client'))
    const work = temp.mkdir('work')
    client.local(['init', '--quiet', '--initial-branch=main'], work)
    client.commit(work, { 'README.md': 'Widgets\n' }, 'first')
    client.local(['init', '--quiet', '--bare', '--initial-branch=main', temp.resolve('remote', 'widgets.git')], temp.path)
    client.local(['push', '--quiet', temp.resolve('remote', 'widgets.git'), 'main'], work)
    const cloned = await client.run(['clone', '--quiet', `${remote.origin}/widgets.git`, temp.resolve('clone')])
    await remote.close()
    expect(cloned.code).toBe(0)
  })

  it('takes a push into a bare repository of its directory', async () => {
    const remote = await gitRemote({ root: temp.resolve('remote') })
    const client = gitClient(temp.mkdir('client'))
    const work = temp.mkdir('work')
    client.local(['init', '--quiet', '--initial-branch=main'], work)
    client.commit(work, { 'README.md': 'Widgets\n' }, 'first')
    client.local(['init', '--quiet', '--bare', '--initial-branch=main', temp.resolve('remote', 'widgets.git')], temp.path)
    const pushed = await client.run(['push', '--quiet', `${remote.origin}/widgets.git`, 'main'], null, work)
    await remote.close()
    expect(pushed.code).toBe(0)
  })

  it('answers 401 to a request without the header it asks for', async () => {
    const remote = await gitRemote({ root: temp.resolve('remote'), authorization: 'Basic c3BlYzpzcGVj' })
    const answer = await fetch(`${remote.origin}/widgets.git/info/refs?service=git-upload-pack`)
    await remote.close()
    expect(answer.status).toBe(401)
  })
})
