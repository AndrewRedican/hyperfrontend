import type { ChildProcess } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A Git host on the loopback interface, for a mirror to push to. */
export interface GitRemote {
  /** The origin it listens on. */
  readonly origin: string
  /** Stops listening, ends every connection and every child, and settles once each has closed. */
  close(): Promise<void>
}

/**
 * Answers one request with Git's own HTTP server program, as a CGI server does.
 *
 * @param root - The directory whose bare repositories are served.
 * @param backend - The program.
 * @param incoming - The request.
 * @param response - Its answer.
 * @returns The program's process.
 */
function serve(root: string, backend: string, incoming: IncomingMessage, response: ServerResponse): ChildProcess {
  const target = createURL(incoming.url as string, 'http://127.0.0.1')
  const header = (name: string): string | undefined => [incoming.headers[name] ?? []].flat()[0]
  const child = spawn(backend, [], {
    env: {
      PATH: process.env['PATH'],
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(root, 'remote.gitconfig'),
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      GATEWAY_INTERFACE: 'CGI/1.1',
      REQUEST_METHOD: incoming.method,
      PATH_INFO: decodeURIComponent(target.pathname),
      QUERY_STRING: target.search.slice(1),
      REMOTE_ADDR: '127.0.0.1',
      // why: the program takes a push only from a request its server says is authenticated
      REMOTE_USER: 'mirror',
      CONTENT_TYPE: header('content-type'),
      CONTENT_LENGTH: header('content-length'),
      HTTP_CONTENT_ENCODING: header('content-encoding'),
      GIT_PROTOCOL: header('git-protocol'),
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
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
    const fields = head
      .subarray(0, end.index)
      .toString('latin1')
      .split(/\r?\n/)
      .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()] as const)
    const status = fields.find(([name]) => name.toLowerCase() === 'status')
    response.writeHead(
      status === undefined ? 200 : parseInt(status[1], 10),
      fields.filter((field) => field !== status).flatMap(([name, value]) => [name, value])
    )
    response.write(head.subarray(end.index + end[0].length))
    head = null
  })
  child.once('close', () => {
    if (head !== null && !response.headersSent) response.writeHead(500)
    response.end()
  })
  return child
}

/**
 * Starts a Git host on a port the operating system picks: Git's own HTTP server program behind a server that asks every request for one
 * `Authorization` header.
 *
 * @param root - The directory whose bare repositories it serves, each at `/<its name>`; it exists.
 * @param authorization - The header every request must carry; one without it is answered 401.
 * @returns The host, listening.
 */
export async function gitRemote(root: string, authorization: string): Promise<GitRemote> {
  const programs = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim()
  writeFileSync(join(root, 'remote.gitconfig'), '')
  const children = createSet<ChildProcess>()
  const server = createServer((incoming, response) => {
    if (incoming.headers.authorization !== authorization) {
      incoming.resume()
      return void response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="remote"' }).end()
    }
    const child = serve(root, join(programs, 'git-http-backend'), incoming, response)
    children.add(child)
    child.once('close', () => children.delete(child))
  })
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      const gone = [...children].map((child) =>
        createPromise<void>((resolve) => {
          child.once('close', () => resolve())
          child.kill('SIGKILL')
        })
      )
      const closed = createPromise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      await promiseAll([closed, ...gone])
    },
  }
}
