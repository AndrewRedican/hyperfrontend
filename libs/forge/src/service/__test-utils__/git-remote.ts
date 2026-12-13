import type { ChildProcess } from 'node:child_process'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, afterEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** The suffix of an executable's file name on the platform the specs run on: `.exe` on Windows, none elsewhere. */
export const EXECUTABLE_SUFFIX = process.platform === 'win32' ? '.exe' : ''

/** One request as a Git remote took it in. */
export interface RemoteRequest {
  /** The request's method. */
  readonly method: string
  /** Its path and query, as Git asked for them. */
  readonly path: string
  /** Its `Authorization` header, or `null` for a request without one. */
  readonly authorization: string | null
  /** Whether it named a whole URL, as a request sent through a proxy does. */
  readonly proxied: boolean
}

/** What a remote answers a request with in place of Git's own answer. */
export interface RemoteAnswer {
  /** The status. */
  readonly status: number
  /** Headers of the answer, such as a redirect's `Location`. */
  readonly headers?: Readonly<Record<string, string>>
  /** The body, as text; none when omitted. */
  readonly body?: string
}

/** What a spec says of its Git remote. */
export interface GitRemoteSetup {
  /** The directory whose bare repositories it serves, each at `/<its name>`; made when it does not exist. */
  readonly root: string
  /** The suffix of an executable's file name on the platform; the running platform's when omitted. */
  readonly suffix?: string
  /** The `Authorization` header every request must carry, answered 401 without it; none asked for when omitted. */
  readonly authorization?: string
  /** Runs before a request is judged or answered, with the request and its place from 0: where a spec moves a ref between two requests of one push. */
  readonly before?: (request: RemoteRequest, index: number) => void
  /** Answers a request in place of Git: an answer of its own, `never` for a request left open until the remote closes, or `null` for Git's. */
  readonly answer?: (request: RemoteRequest, index: number) => RemoteAnswer | 'never' | null
}

/** A Git remote over HTTP on the loopback interface. */
export interface GitRemote {
  /** The origin it listens on, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** Every request taken in, in order. */
  readonly requests: RemoteRequest[]
  /** Settles with a request once that many have been taken in, counted from 1: the wait is on the request itself, never on a time. */
  arrival(count: number): Promise<RemoteRequest>
  /** Stops listening, ends every connection and every child, and settles once each child has closed. */
  close(): Promise<void>
}

/** Someone waiting for a count of requests. */
interface Waiter {
  /** How many requests it waits for. */
  readonly count: number
  /** Settles the wait. */
  readonly settle: (request: RemoteRequest) => void
}

/** A remote that has not been closed: its listener and the children it started. */
interface Open {
  /** The listener. */
  readonly server: Server
  /** The children still running. */
  readonly children: Set<ChildProcess>
}

// note: The longest the question of where Git keeps its programs may take. No test's time limit can end a call that blocks the thread, so the call ends itself.
const EXEC_PATH_TIMEOUT_MS = 20000

// note: The remotes that have not been closed: a test that throws before its own close leaves a listener and perhaps a child, and a spec file's process that still holds one never exits.
const opened = createSet<Open>()

/**
 * Closes a remote: its listener, every connection it holds, and every child it started.
 *
 * @param open - What a spec started and is done with.
 * @returns A promise that settles once the listener and each child have closed.
 */
async function closeRemote(open: Open): Promise<void> {
  opened.delete(open)
  const ended = [...open.children].map((child) =>
    createPromise<void>((resolve) => {
      child.once('close', () => resolve())
      child.kill('SIGKILL')
    })
  )
  const closed = createPromise<void>((resolve) => {
    open.server.close(() => resolve())
    open.server.closeAllConnections()
  })
  await promiseAll([closed, ...ended])
}

/**
 * Closes every remote a test left open.
 *
 * @returns A promise that settles once each has closed.
 */
async function closeLeft(): Promise<void> {
  await promiseAll([...opened].map((open) => closeRemote(open)))
}

afterEach(closeLeft)
after(closeLeft)

/**
 * Finds the program Git serves its smart HTTP protocol with, `git-http-backend`, in the directory Git keeps its own programs in, which
 * `git --exec-path` names. Git installs it there on every platform; a Git built without it, or a `git` that is not on the `PATH`, is an
 * error that says so and where it looked, so a spec that needs a remote fails and is never skipped.
 *
 * @param suffix - The suffix of an executable's file name on the platform: `.exe` on Windows, none elsewhere.
 * @returns The program's absolute path.
 *
 * @example The backend of the Git on the `PATH`
 * ```typescript
 * const backend = gitHttpBackend(EXECUTABLE_SUFFIX)
 * ```
 */
export function gitHttpBackend(suffix: string): string {
  const asked = spawnSync('git', ['--exec-path'], { encoding: 'utf8', timeout: EXEC_PATH_TIMEOUT_MS, windowsHide: true })
  if (asked.error !== undefined || asked.status !== 0) {
    throw createError(`A Git remote for the specs needs Git on the PATH, and \`git --exec-path\` did not answer: ${asked.error?.message}`)
  }
  const backend = join(asked.stdout.trim(), `git-http-backend${suffix}`)
  if (!existsSync(backend)) {
    throw createError(
      `A Git remote for the specs needs Git's own HTTP server program, and there is none at ${backend}. ` +
        'Git installs `git-http-backend` beside its other programs; install a Git that includes it.'
    )
  }
  return backend
}

/**
 * Starts a Git remote on the loopback interface, on a port the operating system chooses: a small CGI server over Git's own
 * `git-http-backend`, which serves every bare repository of a directory for fetches and takes pushes into them. It can ask every request
 * for an `Authorization` header, answer a request by itself, and leave one open, and it keeps every request it took in. A request that
 * names a whole URL is served by its path, so the remote also stands in for an HTTP proxy in front of itself. A remote a failed test
 * leaves open is closed after the test, its children with it.
 *
 * @param setup - The directory it serves, and what differs from a remote that serves anyone.
 * @returns The remote, listening.
 *
 * @example A remote that asks for a credential
 * ```typescript
 * const remote = await gitRemote({ root: temp.resolve('remote'), authorization: `Basic ${Buffer.from('mirror:secret').toString('base64')}` })
 * const url = `${remote.origin}/widgets.git`
 * ```
 */
export async function gitRemote(setup: GitRemoteSetup): Promise<GitRemote> {
  const backend = gitHttpBackend(setup.suffix ?? EXECUTABLE_SUFFIX)
  mkdirSync(setup.root, { recursive: true })
  const configuration = join(setup.root, 'remote.gitconfig')
  writeFileSync(configuration, '')
  const requests: RemoteRequest[] = []
  const waiters = createSet<Waiter>()
  const children = createSet<ChildProcess>()
  const take = (request: RemoteRequest): void => {
    requests.push(request)
    for (const waiter of [...waiters].filter((entry) => entry.count === requests.length)) {
      waiters.delete(waiter)
      waiter.settle(request)
    }
  }
  const serve = (incoming: IncomingMessage, response: ServerResponse, target: URL): void => {
    const header = (name: string): string | undefined => [incoming.headers[name] ?? []].flat()[0]
    const child = spawn(backend, [], {
      env: {
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        TEMP: process.env['TEMP'],
        TMP: process.env['TMP'],
        HOME: setup.root,
        USERPROFILE: setup.root,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: configuration,
        GIT_PROJECT_ROOT: setup.root,
        GIT_HTTP_EXPORT_ALL: '1',
        GATEWAY_INTERFACE: 'CGI/1.1',
        REQUEST_METHOD: incoming.method,
        PATH_INFO: decodeURIComponent(target.pathname),
        QUERY_STRING: target.search.slice(1),
        REMOTE_ADDR: '127.0.0.1',
        // why: the backend takes a push only from a request its server says is authenticated
        REMOTE_USER: 'spec',
        CONTENT_TYPE: header('content-type'),
        CONTENT_LENGTH: header('content-length'),
        HTTP_CONTENT_ENCODING: header('content-encoding'),
        GIT_PROTOCOL: header('git-protocol'),
      },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    children.add(child)
    // why: a child ended while its request was still arriving closes its input, which is no failure of the remote's
    child.stdin.on('error', () => undefined)
    incoming.pipe(child.stdin)
    let head: Buffer | null = Buffer.alloc(0)
    child.stdout.on('data', (chunk: Buffer) => {
      if (head === null) return void response.write(chunk)
      head = Buffer.concat([head, chunk])
      // how: a CGI program writes its headers, an empty line, then the body; its `Status` header is the answer's status
      const end = /\r?\n\r?\n/.exec(head.toString('latin1'))
      if (end === null) return
      const lines = head
        .subarray(0, end.index)
        .toString('latin1')
        .split(/\r?\n/)
        .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()] as const)
      const status = lines.find(([name]) => name.toLowerCase() === 'status')
      response.writeHead(
        status === undefined ? 200 : parseInt(status[1], 10),
        lines.filter((line) => line !== status).flatMap(([name, value]) => [name, value])
      )
      response.write(head.subarray(end.index + end[0].length))
      head = null
    })
    child.once('close', () => {
      children.delete(child)
      if (head !== null && !response.headersSent) response.writeHead(500)
      response.end()
    })
  }
  const server = createServer((incoming, response) => {
    const url = incoming.url as string
    const target = createURL(url, 'http://127.0.0.1')
    const request: RemoteRequest = {
      method: incoming.method as string,
      path: `${target.pathname}${target.search}`,
      authorization: incoming.headers.authorization ?? null,
      proxied: !url.startsWith('/'),
    }
    const index = requests.length
    setup.before?.(request, index)
    const answer = setup.answer?.(request, index) ?? null
    take(request)
    if (answer === 'never') return
    if (answer !== null) return void response.writeHead(answer.status, answer.headers).end(answer.body)
    if (setup.authorization !== undefined && request.authorization !== setup.authorization) {
      return void response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="spec"' }).end()
    }
    serve(incoming, response, target)
  })
  const open: Open = { server, children }
  opened.add(open)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    arrival: (count) =>
      createPromise<RemoteRequest>((settle) => {
        const arrived = requests[count - 1]
        if (arrived === undefined) waiters.add({ count, settle })
        else settle(arrived)
      }),
    close: () => closeRemote(open),
  }
}
