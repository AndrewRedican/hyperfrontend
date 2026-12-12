#!/usr/bin/env node
/**
 * Serves the docs site for review with everything a local site cannot otherwise reach.
 *
 * The site reads the run state and the statistics service in the browser, and both answer only the origins the deployed site is served
 * from; the deployed demos, likewise, let only the deployed site frame them. So a plain local server draws those pages empty. This starts
 * the dev server and stands one port in front of it that also relays the two services, which makes every read same-origin. With `--demos`
 * it relays the deployed demos too, each on the port the dev build embeds it from.
 *
 * Every relay listens on the loopback interface only, answers `GET` and `HEAD` only, and reaches only the origin written here: what it
 * serves is what those origins already serve anyone.
 */
import { spawn } from 'node:child_process'
import { createServer, request } from 'node:http'
import { createRequire } from 'node:module'
import { connect } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOOPBACK = '127.0.0.1'

// note: The port a reviewer opens, and the port the dev server takes behind it.
const PORT = Number(process.env.PREVIEW_PORT ?? 3200)
const SITE_PORT = PORT + 1

// note: The services the site reads in the browser: the path each is relayed under, the variable that points the site at it, and its origin.
const SERVICES = [
  { prefix: '/__runs', variable: 'NEXT_PUBLIC_RUN_STATE_ORIGIN', origin: 'https://runs.hyperfrontend.dev' },
  { prefix: '/__stats', variable: 'NEXT_PUBLIC_STATISTICS_ORIGIN', origin: 'https://stats.hyperfrontend.dev' },
]

// note: The deployed demos, each on the port `.env.development` embeds it from; a demo served locally takes the same port instead.
const DEMOS = [
  { port: 4280, origin: 'https://demo-clock-production.up.railway.app' },
  { port: 4281, origin: 'https://demo-heartbeat-production.up.railway.app' },
  { port: 4282, origin: 'https://demo-koi-pond-production.up.railway.app' },
]

// note: What an answer keeps on its way back. A demo's own headers say who may frame it, which is the deployed site alone, so they stay behind.
const KEPT_HEADERS = ['content-type', 'cache-control', 'etag', 'last-modified']

/**
 * Writes the address a request's path names at an origin, each part of the path encoded again.
 *
 * Nothing the request brought reaches the address as it came: a segment or a query value is decoded and encoded on its way in, so
 * none can carry a `/`, an `@` or a `:` that would be read as part of the host. What lands anywhere but the origin is refused all the same.
 *
 * @param {string} origin - The origin relayed, without a trailing slash.
 * @param {string} requestPath - The path and query asked for.
 * @returns {string | null} The address, or null for a path that is malformed or does not start at the origin's root.
 */
function addressAt(origin, requestPath) {
  const cut = requestPath.indexOf('?')
  try {
    const segments = (cut === -1 ? requestPath : requestPath.slice(0, cut))
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
    // note: A path starts with `/`, so what precedes the first one is empty; an empty segment further in is how a path names a host.
    if (segments[0] !== '' || segments.slice(1, -1).includes('')) return null
    const pairs = [...new URLSearchParams(cut === -1 ? '' : requestPath.slice(cut + 1))].map(
      ([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`
    )
    const address = `${origin}${segments.join('/')}${pairs.length === 0 ? '' : `?${pairs.join('&')}`}`
    return new URL(address).origin === origin ? address : null
  } catch {
    // note: A percent sign that encodes nothing.
    return null
  }
}

/**
 * Answers a request with what an origin answers for a path, and nothing the request brought but its validator.
 *
 * @param {string} origin - The origin relayed, without a trailing slash.
 * @param {string} requestPath - The path and query asked for.
 * @param {import('node:http').IncomingMessage} asked - The request.
 * @param {import('node:http').ServerResponse} answer - The response to write.
 * @returns {Promise<void>} Once the answer is written.
 */
async function relay(origin, requestPath, asked, answer) {
  if (asked.method !== 'GET' && asked.method !== 'HEAD') {
    answer.writeHead(405, { allow: 'GET, HEAD' }).end()
    return
  }
  const target = addressAt(origin, requestPath)
  if (target === null) {
    answer.writeHead(400).end()
    return
  }
  try {
    const validator = asked.headers['if-none-match']
    const upstream = await fetch(target, { method: asked.method, headers: validator === undefined ? {} : { 'if-none-match': validator } })
    const headers = {}
    for (const name of KEPT_HEADERS) {
      const value = upstream.headers.get(name)
      if (value !== null) headers[name] = value
    }
    answer.writeHead(upstream.status, headers).end(Buffer.from(await upstream.arrayBuffer()))
  } catch (error) {
    answer.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(`${origin} did not answer: ${error.message}`)
  }
}

/**
 * Passes a request on to the dev server as it came.
 *
 * @param {import('node:http').IncomingMessage} asked - The request.
 * @param {import('node:http').ServerResponse} answer - The response to write.
 */
function toSite(asked, answer) {
  const forward = request({ host: LOOPBACK, port: SITE_PORT, method: asked.method, path: asked.url, headers: asked.headers }, (served) => {
    answer.writeHead(served.statusCode ?? 502, served.headers)
    served.pipe(answer)
  })
  forward.on('error', () => {
    answer.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end('The site is still starting. Reload in a moment.')
  })
  asked.pipe(forward)
}

/**
 * Passes a WebSocket upgrade on to the dev server, whose live reload speaks over one.
 *
 * @param {import('node:http').IncomingMessage} asked - The upgrade request.
 * @param {import('node:stream').Duplex} socket - The reviewer's connection.
 * @param {Buffer} head - What arrived after the request's headers.
 */
function upgradeToSite(asked, socket, head) {
  const site = connect(SITE_PORT, LOOPBACK, () => {
    const lines = [`${asked.method} ${asked.url} HTTP/1.1`]
    for (let index = 0; index < asked.rawHeaders.length; index += 2)
      lines.push(`${asked.rawHeaders[index]}: ${asked.rawHeaders[index + 1]}`)
    site.write(`${lines.join('\r\n')}\r\n\r\n`)
    site.write(head)
    socket.pipe(site).pipe(socket)
  })
  site.on('error', () => socket.destroy())
  socket.on('error', () => site.destroy())
}

/**
 * Listens on a loopback port, and names what holds the port when it is taken.
 *
 * @param {import('node:http').Server} server - The server.
 * @param {number} port - The port.
 * @param {string} what - What the port serves, for the message.
 */
function listen(server, port, what) {
  server.on('error', (error) => {
    process.stderr.write(`Port ${port} (${what}) cannot be taken: ${error.message}\n`)
    process.exit(1)
  })
  server.listen(port, LOOPBACK)
}

const site = spawn(
  process.execPath,
  [createRequire(import.meta.url).resolve('next/dist/bin/next'), 'dev', '--webpack', '-H', LOOPBACK, '-p', `${SITE_PORT}`],
  {
    cwd: SITE_ROOT,
    stdio: 'inherit',
    // why: a path in place of an origin makes the browser ask the port the page came from, wherever that port is forwarded to
    env: { ...process.env, ...Object.fromEntries(SERVICES.map((service) => [service.variable, service.prefix])) },
  }
)
site.on('exit', (code) => process.exit(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => site.kill(signal))

const front = createServer((asked, answer) => {
  const service = SERVICES.find((candidate) => asked.url.startsWith(`${candidate.prefix}/`))
  if (service === undefined) toSite(asked, answer)
  else void relay(service.origin, asked.url.slice(service.prefix.length), asked, answer)
})
front.on('upgrade', upgradeToSite)
listen(front, PORT, 'the site')

if (process.argv.includes('--demos')) {
  for (const demo of DEMOS) {
    listen(
      createServer((asked, answer) => void relay(demo.origin, asked.url, asked, answer)),
      demo.port,
      demo.origin
    )
  }
}

process.stdout.write(`\nReview the site at http://localhost:${PORT}/\n\n`)
