import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitClient } from '../__test-utils__/git-client'
import { ORIGIN, startOwned } from '../__test-utils__/owner'

describe('the transport', () => {
  const temp = useTempDir()

  it('takes a push and serves a clone of it', async () => {
    const { forge, api, owner } = await startOwned({ dataDir: temp.mkdir('data') })
    await api('PUT', '/repositories/acme/widgets', owner, { visibility: 'public', defaultBranch: 'main' })
    const made = await forge.send(
      'POST',
      '/-/tokens',
      { Cookie: owner, Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      'name=ci&scope=write&days=1'
    )
    const token = /<pre class="token">([^<]+)<\/pre>/.exec(made.body)?.[1] as string
    const client = gitClient(temp.mkdir('client'))
    const work = temp.mkdir('work')
    client.local(['init', '--quiet', '--initial-branch=main'], work)
    client.commit(work, { 'README.md': 'Widgets\n', 'big.bin': Buffer.alloc(3000000, 7) }, 'first')
    const pushed = await client.run(['push', `${forge.origin}/acme/widgets.git`, 'main'], token, work)
    const cloned = await client.run(['clone', '--quiet', `${forge.origin}/acme/widgets.git`, temp.resolve('clone')])
    const audit = await forge.stores.audit.read('forge')
    await forge.stop()
    expect({
      pushed: [pushed.code, pushed.stderr],
      cloned: cloned.code,
      readme: temp.read('clone/README.md'),
      audit: audit.data.map((entry) => entry.action),
    }).toEqual({
      pushed: [0, expect.any(String)],
      cloned: 0,
      readme: 'Widgets\n',
      audit: expect.arrayContaining(['push']),
    })
  })

  it('tells a Git client why it may not push', async () => {
    const { forge, api, owner } = await startOwned({ dataDir: temp.mkdir('data') })
    await api('PUT', '/repositories/acme/widgets', owner, { visibility: 'public', defaultBranch: 'main' })
    const made = await forge.send(
      'POST',
      '/-/tokens',
      { Cookie: owner, Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      'name=reader&scope=read&days=1'
    )
    const token = /<pre class="token">([^<]+)<\/pre>/.exec(made.body)?.[1] as string
    const client = gitClient(temp.mkdir('client'))
    const work = temp.mkdir('work')
    client.local(['init', '--quiet', '--initial-branch=main'], work)
    client.commit(work, { 'README.md': 'Widgets\n' }, 'first')
    const pushed = await client.run(['push', `${forge.origin}/acme/widgets.git`, 'main'], token, work)
    await forge.stop()
    expect(pushed.stderr).toContain('remote: You may read this repository but not push to it')
  })
})
