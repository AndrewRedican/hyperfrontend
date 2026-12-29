import type { AddressInfo } from 'node:net'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A stand-in for the address a CI host gives a job to ask its workload tokens at. */
export interface TokenEndpoint {
  /** The address, as `ACTIONS_ID_TOKEN_REQUEST_URL` holds it: the audience is appended as one more parameter. */
  readonly url: string
  /** The bearer a request must carry, as `ACTIONS_ID_TOKEN_REQUEST_TOKEN` holds it. */
  readonly bearer: string
  /** The audience of each token asked for, in order. */
  readonly asked: () => readonly string[]
  /** Stops answering. */
  close(): Promise<void>
}

/** How the publish script ended. */
export interface JobExit {
  /** Its exit code. */
  readonly code: number | null
  /** Everything it wrote to standard output. */
  readonly stdout: string
  /** Everything it wrote to standard error. */
  readonly stderr: string
}

/** The script the main run's `artifact-host` job runs, relative to the workspace root. */
const SCRIPT = join('apps', 'artifact-host', 'scripts', 'publish-shells.mjs')

/**
 * Serves workload tokens on a free port of the loopback interface, as a CI host does for a job that may ask: a request with the bearer gets
 * `{ "value": <token> }`, any other a 401.
 *
 * @param mint - Makes the token for an audience; each call is one token asked.
 * @returns The endpoint, and how to stop it.
 */
export async function serveTokens(mint: (audience: string) => string): Promise<TokenEndpoint> {
  const bearer = 'the-bearer-of-the-token-request'
  const asked: string[] = []
  const server = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${bearer}`) {
      response.writeHead(401).end()
      return
    }
    const audience = createURL(request.url ?? '', 'http://127.0.0.1').searchParams.get('audience') ?? ''
    asked.push(audience)
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(stringify({ value: mint(audience) }))
  })
  // why: port 0 lets the operating system pick a free port, and the loopback interface keeps the listener off the network
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/token?api-version=2.0`,
    bearer,
    asked: () => asked,
    close: () => {
      server.closeAllConnections()
      return createPromise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/**
 * Runs the publish script as the job does, `node` on the script with no shell, with only the variables it reads.
 *
 * @param root - The workspace root.
 * @param env - The script's variables.
 * @param directory - The directory of tarballs it publishes; the docs site's vendored ones when omitted.
 * @returns How it ended and what it wrote.
 */
export function runPublishScript(root: string, env: Readonly<Record<string, string>>, directory?: string): Promise<JobExit> {
  const child = spawn(process.execPath, [join(root, SCRIPT), ...(directory === undefined ? [] : [directory])], {
    cwd: root,
    env: { PATH: process.env['PATH'] ?? '', HF_ARTIFACT_HOST_RETRY_MS: '10', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
  return createPromise<JobExit>((resolve) => child.once('close', (code) => resolve({ code, stdout, stderr })))
}
