import type { GitClient } from './git-client'
import type { OwnedForge } from './owner'
import type { SpecForgeSetup } from './service'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { gitClient } from './git-client'
import { ORIGIN, startOwned } from './owner'

const STAND_IN = fileURLToPath(createURL('./stand-in-git.ts', import.meta.url))

/** An instance with two repositories, a Git client, the owner's write token and a log of every Git call. */
export interface TransportForge extends OwnedForge {
  /** A client of its own. */
  readonly client: GitClient
  /** The owner's token with `git:write`. */
  readonly token: string
  /** A working tree with one commit on `main`. */
  readonly work: string
  /** The address of a repository. */
  url(name: string): string
  /** The Git calls made since the last read, each its arguments. */
  calls(): readonly string[]
  /** Makes a token by the profile page's form for a session. */
  tokenFor(cookie: string, scope: 'read' | 'write' | 'admin'): Promise<string>
}

/**
 * Starts an instance whose every Git call is logged, with `acme/public` and `acme/private` created, a client, a working tree of one commit
 * and the owner's write token.
 *
 * @param root - A directory of the spec's own.
 * @param setup - What differs from the specs' instance.
 * @returns The instance and its helpers.
 *
 * @example A clone of the public repository
 * ```typescript
 * const transport = await startTransport(temp.path)
 * await transport.client.run(['clone', transport.url('public'), 'clone'], null, temp.path)
 * ```
 */
export async function startTransport(root: string, setup: Partial<SpecForgeSetup> = {}): Promise<TransportForge> {
  const log = join(root, 'git.log')
  writeFileSync(log, '')
  for (const directory of ['data', 'client', 'work']) mkdirSync(join(root, directory), { recursive: true })
  const owned = await startOwned({
    dataDir: join(root, 'data'),
    ...setup,
    options: { git: [process.execPath, STAND_IN, `log:${log}`], ...setup.options },
  })
  for (const [name, visibility] of [
    ['public', 'public'],
    ['private', 'private'],
  ]) {
    await owned.api('PUT', `/repositories/acme/${name}`, owned.owner, { visibility, defaultBranch: 'main' })
  }
  const tokenFor = async (cookie: string, scope: string): Promise<string> => {
    const made = await owned.forge.send(
      'POST',
      '/-/tokens',
      { Cookie: cookie, Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      `name=spec&scope=${scope}&days=1`
    )
    return /<pre class="token">([^<]+)<\/pre>/.exec(made.body)?.[1] as string
  }
  const client = gitClient(join(root, 'client'))
  const work = join(root, 'work')
  client.local(['init', '--quiet', '--initial-branch=main'], work)
  client.commit(work, { 'README.md': 'Widgets\n' }, 'first')
  let read = readFileSync(log, 'utf8').length
  return {
    ...owned,
    client,
    work,
    token: await tokenFor(owned.owner, 'write'),
    url: (name) => `${owned.forge.origin}/acme/${name}.git`,
    calls: () => {
      const text = readFileSync(log, 'utf8')
      const fresh = text.slice(read)
      read = text.length
      return fresh.split(/\r?\n/).filter((line) => line !== '')
    },
    tokenFor,
  }
}
