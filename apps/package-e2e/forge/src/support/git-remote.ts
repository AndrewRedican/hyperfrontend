/**
 * A Git remote for the service suite's mirrors: a small CGI server on `node:http` over Git's own `git-http-backend`, which
 * serves the bare repositories of one directory, takes pushes into them, and asks every request for one `Authorization`
 * header.
 *
 * @module git-remote
 */

import type { ChildProcess } from 'node:child_process'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

/** A Git remote over HTTP on the loopback interface. */
export interface GitRemote {
  /** The origin it listens on, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** How many requests carried the header it asks for, and so were served by Git. */
  readonly served: () => number
  /** Stops listening, ends every connection and every child, and settles once each has closed. */
  close(): Promise<void>
}

/**
 * Finds the program Git serves its smart HTTP protocol with, in the directory `git --exec-path` names.
 *
 * @returns The program's absolute path.
 */
function gitHttpBackend(): string {
  const asked = spawnSync('git', ['--exec-path'], { encoding: 'utf8', timeout: 20000, windowsHide: true })
  if (asked.error !== undefined || asked.status !== 0) throw new Error(`\`git --exec-path\` did not answer: ${asked.error?.message}`)
  const backend = join(asked.stdout.trim(), `git-http-backend${process.platform === 'win32' ? '.exe' : ''}`)
  if (!existsSync(backend))
    throw new Error(`Git's own HTTP server program is not at ${backend}; install a Git that includes git-http-backend.`)
  return backend
}

/**
 * Starts a Git remote on a port the operating system chooses.
 *
 * @param root - The directory whose bare repositories it serves, each at `/<its name>`; it exists.
 * @param authorization - The `Authorization` header every request must carry; one without it is answered 401.
 * @returns The remote, listening.
 */
export async function gitRemote(root: string, authorization: string): Promise<GitRemote> {
  const backend = gitHttpBackend()
  const configuration = join(root, 'remote.gitconfig')
  writeFileSync(configuration, '')
  const children = new Set<ChildProcess>()
  let served = 0
  const serve = (incoming: IncomingMessage, response: ServerResponse): void => {
    const target = new URL(incoming.url as string, 'http://127.0.0.1')
    const header = (name: string): string | undefined => [incoming.headers[name] ?? []].flat()[0]
    const child = spawn(backend, [], {
      env: {
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        TEMP: process.env['TEMP'],
        TMP: process.env['TMP'],
        HOME: root,
        USERPROFILE: root,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: configuration,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        GATEWAY_INTERFACE: 'CGI/1.1',
        REQUEST_METHOD: incoming.method,
        PATH_INFO: decodeURIComponent(target.pathname),
        QUERY_STRING: target.search.slice(1),
        REMOTE_ADDR: '127.0.0.1',
        // why: the backend takes a push only from a request its server says is authenticated
        REMOTE_USER: 'mirror',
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
      children.delete(child)
      if (head !== null && !response.headersSent) response.writeHead(500)
      response.end()
    })
  }
  const server: Server = createServer((incoming, response) => {
    if (incoming.headers.authorization !== authorization) {
      incoming.resume()
      return void response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="remote"' }).end()
    }
    served += 1
    serve(incoming, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    served: () => served,
    close: async () => {
      const gone = [...children].map(
        (child) =>
          new Promise<void>((resolve) => {
            child.once('close', () => resolve())
            child.kill('SIGKILL')
          })
      )
      const closed = new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      await Promise.all([closed, ...gone])
    },
  }
}
