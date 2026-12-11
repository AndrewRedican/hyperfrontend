#!/usr/bin/env node
/**
 * Places the built @hyperfrontend/server in a throwaway consumer outside the workspace and checks
 * what a consumer does with it on the running Node.js, with all seven of its entries resolved through
 * `import` and through `require`: a config is validated and the static server binds a port the
 * operating system picks, serves one file with its header rules and the encoding the request asked
 * for, answers the conditional request that follows with 304, and closes; an environment is loaded
 * and a service started from its values answers one routed request and closes; the runner takes a
 * service from its started line to its exit code over a process handed to it; and the served
 * directory is indexed as a release and verified against its own manifest. A schedule runs a turn
 * and reports it as one line, survives a turn that throws, stops a turn in flight through its
 * signal, runs nothing on a signal that has already aborted, and runs beside a listener under the
 * runner; and a list of origins is read from one variable. Of the identity entry: a session is
 * issued and read back as valid under both protections; a verifier accepts an RS256 and an ES256
 * token against a key set made here and refuses one whose signature was changed; a principal a
 * gateway signed is read by a service as the caller that went in; and a provider fetches a discovery
 * document from a loopback server through the entry's own HTTP client and begins a sign-in. Of the
 * store entry: a value is set, read and taken on the memory key-value store; a blob is put from a
 * stream into a directory, read back, and created at the whole millisecond that was written; three
 * records are appended to a file audit log, which is opened again and read by cursor; a request over
 * a rate limit is answered 429 with `Retry-After`; and a text store writes once from absent. Of the
 * SQLite entry: it loads on every Node.js, and opening it writes, reads, closes and leaves a directory
 * that can be removed from Node.js 24, and below that throws its code and its sentence. Plain
 * JavaScript with no dependencies, so it runs on the package's floor release.
 *
 * The built package is copied into the consumer's `node_modules` where an install would put it,
 * because the npm that ships beside a current Node.js does not run on the floor release. That is
 * the same tree an install produces only while the package declares no dependencies, which the
 * first check holds it to.
 *
 * Usage, from the workspace root after `npx hf run lib-server:build`:
 *
 *   node apps/package-e2e/server/scripts/consumer-smoke.mjs
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', '..', 'dist', 'libs', 'server')

// note: Long enough to cross the size below which the server leaves a body unencoded.
const SCRIPT = `export const rows = [\n${"  'a row the compressor folds into the one before it',\n".repeat(40)}]\n`

// note: A time whose modification time reads back a fraction below what was written on Node.js 18 and 20.
const WRITTEN_AT = 1700000000001

// note: The SQLite entry opens from Node.js 24; below it the entry still loads, and opening it throws one sentence.
const SQLITE_OPENS = Number(process.versions.node.split('.')[0]) >= 24

/** The sentence the SQLite entry refuses to open with on the running Node.js when that is below its floor. */
const SQLITE_REFUSAL = `@hyperfrontend/server/store/sqlite needs node:sqlite, which Node.js ${process.versions.node} does not provide. It runs on Node.js 24 or later; on earlier versions use the memory and file built-ins of @hyperfrontend/server/store.`

/** What each module system brings in, and how it names the encoding it asks for. */
const KINDS = [
  {
    kind: 'import',
    file: 'serve.mjs',
    encoding: 'br',
    prologue: [
      "import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'",
      "import { EventEmitter } from 'node:events'",
      "import { existsSync, mkdirSync, rmSync } from 'node:fs'",
      "import { createServer, get } from 'node:http'",
      "import { join } from 'node:path'",
      "import { Readable } from 'node:stream'",
      "import { brotliDecompressSync as decode } from 'node:zlib'",
      "import { defineService, formatEvent, guard, jsonResponse, route, router, runService, startSchedule, startService, startStaticServer } from '@hyperfrontend/server'",
      "import { asList, asOrigin, asPort, asText, defineEnvironment, optional } from '@hyperfrontend/server/environment'",
      "import { asKeyRing, createIdentityProvider, createPrincipalForwarder, createSessions, createTokenVerifier, forwardedPrincipal, requireIdentity } from '@hyperfrontend/server/identity'",
      "import { createReleaseManifest, verifyRelease } from '@hyperfrontend/server/manifest'",
      "import { isolationRules, validateServeConfig } from '@hyperfrontend/server/policy'",
      "import { directoryBlobStore, fileAuditLog, memoryKeyValueStore, rateLimit, tenantTextStore } from '@hyperfrontend/server/store'",
      "import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'",
    ],
  },
  {
    kind: 'require',
    file: 'serve.cjs',
    encoding: 'gzip',
    prologue: [
      "'use strict'",
      "const { createHash, generateKeyPairSync, randomBytes, sign } = require('node:crypto')",
      "const { EventEmitter } = require('node:events')",
      "const { existsSync, mkdirSync, rmSync } = require('node:fs')",
      "const { createServer, get } = require('node:http')",
      "const { join } = require('node:path')",
      "const { Readable } = require('node:stream')",
      "const { gunzipSync: decode } = require('node:zlib')",
      "const { defineService, formatEvent, guard, jsonResponse, route, router, runService, startSchedule, startService, startStaticServer } = require('@hyperfrontend/server')",
      "const { asList, asOrigin, asPort, asText, defineEnvironment, optional } = require('@hyperfrontend/server/environment')",
      "const { asKeyRing, createIdentityProvider, createPrincipalForwarder, createSessions, createTokenVerifier, forwardedPrincipal, requireIdentity } = require('@hyperfrontend/server/identity')",
      "const { createReleaseManifest, verifyRelease } = require('@hyperfrontend/server/manifest')",
      "const { isolationRules, validateServeConfig } = require('@hyperfrontend/server/policy')",
      "const { directoryBlobStore, fileAuditLog, memoryKeyValueStore, rateLimit, tenantTextStore } = require('@hyperfrontend/server/store')",
      "const { openSqliteStores } = require('@hyperfrontend/server/store/sqlite')",
    ],
  },
]

/** The consumer's program, the same under both module systems once its prologue has run. */
const PROGRAM = [
  'const [root, encoding, scratch] = process.argv.slice(2)',
  '',
  'const request = (port, path, headers) =>',
  '  new Promise((resolve, reject) => {',
  "    get({ host: '127.0.0.1', port, path, agent: false, headers }, (response) => {",
  '      const chunks = []',
  "      response.on('data', (chunk) => chunks.push(chunk))",
  "      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }))",
  "    }).on('error', reject)",
  '  })',
  '',
  'const declare = () =>',
  "  defineEnvironment({ http: { PORT: optional(asPort({ allowZero: true }), 8080), HOST: optional(asText(), '127.0.0.1') } })",
  "const table = () => [router({ 'things.read': route('GET', '/things/:id', (incoming) => jsonResponse(200, { id: incoming.params.id })) })]",
  '',
  'const serveFiles = async () => {',
  "  const authored = { isolation: 'require-corp', headers: [{ suffix: '.js', headers: { 'Cache-Control': 'no-cache' } }] }",
  "  const config = validateServeConfig(authored, 'smoke')",
  '  const headers = [...isolationRules(config.isolation), ...config.headers]',
  "  const server = await startStaticServer({ root, port: 0, host: '127.0.0.1', log: false, headers })",
  '  try {',
  "    const served = await request(server.port, '/app.js', { 'accept-encoding': encoding })",
  "    const again = await request(server.port, '/app.js', { 'if-none-match': served.headers.etag })",
  '    return {',
  '      status: served.status,',
  "      cacheControl: served.headers['cache-control'],",
  "      embedderPolicy: served.headers['cross-origin-embedder-policy'],",
  "      encoding: served.headers['content-encoding'],",
  "      text: decode(served.body).toString('utf8'),",
  '      revalidated: again.status,',
  '    }',
  '  } finally {',
  '    await server.close()',
  '  }',
  '}',
  '',
  'const serveRoute = async () => {',
  "  const values = declare().load({ PORT: '0' })",
  '  const service = await startService({ steps: table(), port: values.http.PORT, host: values.http.HOST })',
  '  try {',
  "    const answered = await request(service.port, '/things/7', {})",
  '    return {',
  '      port: values.http.PORT,',
  '      host: values.http.HOST,',
  '      rooted: service.url === `http://127.0.0.1:${service.port}/`,',
  '      status: answered.status,',
  "      body: answered.body.toString('utf8'),",
  '    }',
  '  } finally {',
  '    await service.close()',
  '  }',
  '}',
  '',
  'const runWhole = async () => {',
  '  const lines = []',
  '  const exits = []',
  '  const waiting = []',
  '  const output = {',
  '    write: (text, done) => {',
  '      lines.push(text)',
  '      waiting.splice(0).forEach((look) => look())',
  '      if (done) done()',
  '    },',
  '  }',
  '  const written = (opening) =>',
  '    new Promise((resolve) => {',
  '      const look = () => {',
  '        const line = lines.find((text) => text.startsWith(opening))',
  '        if (line === undefined) waiting.push(look)',
  '        else resolve(line)',
  '      }',
  '      look()',
  '    })',
  '  const stood = Object.assign(new EventEmitter(), {',
  "    env: { PORT: '0' },",
  '    platform: process.platform,',
  '    stdout: output,',
  '    stderr: output,',
  '    exit: (code) => exits.push(code),',
  '  })',
  '  const definition = defineService({',
  '    environment: declare(),',
  '    start: (values, context) =>',
  '      startService({ steps: table(), port: values.http.PORT, host: values.http.HOST }, { report: context.report }),',
  '  })',
  '  const code = runService(definition, { process: stood, build: null })',
  "  const started = await Promise.race([written('started port='), code.then(() => null)])",
  "  if (started === null) throw new Error(`the run ended before it started: ${lines.join('')}`)",
  "  const answered = await request(Number(started.slice('started port='.length)), '/things/9', {})",
  "  await written('request ')",
  "  stood.emit('SIGTERM')",
  '  return { code: await code, exits, status: answered.status, lines: lines.map((text) => text.split(/[ \\n]/)[0]) }',
  '}',
  '',
  'const indexRelease = async () => {',
  "  const manifest = createReleaseManifest({ root, name: 'consumer-site', version: '1.0.0' })",
  '  return { files: manifest.files.map((file) => [file.path, file.size, file.sha256]), issues: verifyRelease(root, manifest) }',
  '}',
  '',
  "const lineOf = (event) => formatEvent(event).replace(/ ms=\\d+/, ' ms=N').replace(/ since=\\d+/, '')",
  '',
  'const turnOnce = async () => {',
  '  const lines = []',
  '  let reported',
  '  const first = new Promise((resolve) => {',
  '    reported = resolve',
  '  })',
  '  const schedule = startSchedule(',
  "    { name: 'smoke', everyMs: 60000, turn: ({ annotate }) => annotate('result', 'idle') },",
  '    { report: (event) => reported(lines.push(lineOf(event))) }',
  '  )',
  '  await first',
  '  await schedule.close()',
  '  return { lines, completed: schedule.completed() }',
  '}',
  '',
  'const turnAfterFailure = async () => {',
  '  const lines = []',
  '  let calls = 0',
  '  let reported',
  '  const second = new Promise((resolve) => {',
  '    reported = resolve',
  '  })',
  '  const turn = () => {',
  '    calls += 1',
  "    if (calls === 1) throw new TypeError('the first turn fails')",
  '  }',
  '  const report = (event) => {',
  '    if (lines.push(lineOf(event)) === 2) reported()',
  '  }',
  "  const schedule = startSchedule({ name: 'smoke', everyMs: 20, turn }, { report })",
  '  await second',
  '  await schedule.close()',
  '  return { lines, calls }',
  '}',
  '',
  'const stopTurn = async () => {',
  '  const lines = []',
  '  const reasons = []',
  '  let called',
  '  const inFlight = new Promise((resolve) => {',
  '    called = resolve',
  '  })',
  '  const turn = ({ signal }) =>',
  '    new Promise((resolve, reject) => {',
  "      signal.addEventListener('abort', () => reject(reasons.push(signal.reason)))",
  '      called()',
  '    })',
  "  const schedule = startSchedule({ name: 'smoke', everyMs: 60000, turn }, { report: (event) => lines.push(lineOf(event)) })",
  '  await inFlight',
  '  await schedule.close()',
  '  return { lines, reasons: reasons.map((reason) => [reason instanceof Error, reason.name, reason.message]) }',
  '}',
  '',
  'const startAborted = async () => {',
  '  const controller = new AbortController()',
  '  controller.abort()',
  '  const seen = []',
  "  const turn = () => seen.push('turn')",
  "  const schedule = startSchedule({ name: 'smoke', everyMs: 1, turn }, { signal: controller.signal, report: () => seen.push('event') })",
  '  await new Promise((resolve) => setTimeout(resolve, 30))',
  '  await schedule.close()',
  '  return { seen, completed: schedule.completed(), stalled: schedule.stalled() }',
  '}',
  '',
  'const runScheduled = async () => {',
  '  const lines = []',
  '  const exits = []',
  '  const waiting = []',
  '  const output = {',
  '    write: (text, done) => {',
  '      lines.push(text)',
  '      waiting.splice(0).forEach((look) => look())',
  '      if (done) done()',
  '    },',
  '  }',
  '  const written = (opening) =>',
  '    new Promise((resolve) => {',
  '      const look = () => {',
  '        const line = lines.find((text) => text.startsWith(opening))',
  '        if (line === undefined) waiting.push(look)',
  '        else resolve(line)',
  '      }',
  '      look()',
  '    })',
  '  const stood = Object.assign(new EventEmitter(), {',
  "    env: { PORT: '0' },",
  '    platform: process.platform,',
  '    stdout: output,',
  '    stderr: output,',
  '    exit: (code) => exits.push(code),',
  '  })',
  '  const definition = defineService({',
  '    environment: declare(),',
  '    start: async (values, context) => {',
  '      const handle = await startService({ steps: table(), port: values.http.PORT, host: values.http.HOST }, { report: context.report })',
  '      const schedule = startSchedule(',
  "        { name: 'smoke', everyMs: 60000, turn: ({ annotate }) => annotate('result', 'idle') },",
  '        { report: context.report, signal: context.signal }',
  '      )',
  '      const close = async () => {',
  '        await schedule.close()',
  '        await handle.close()',
  '      }',
  '      return { port: handle.port, close }',
  '    },',
  '  })',
  '  const code = runService(definition, { process: stood, build: null })',
  "  const turned = await Promise.race([written('turn '), code.then(() => null)])",
  "  if (turned === null) throw new Error(`the run ended before a turn was reported: ${lines.join('')}`)",
  "  stood.emit('SIGTERM')",
  "  const turn = turned.replace(/ ms=\\d+/, ' ms=N')",
  '  return { code: await code, exits, turn, lines: lines.map((text) => text.split(/[ \\n]/)[0]) }',
  '}',
  '',
  'const readList = async () => {',
  '  const origins = asList(asOrigin())',
  "  const read = origins.read('https://a.example, https://b.example')",
  "  return { read, refused: origins.read('https://a.example,') === undefined, expected: origins.expected }",
  '}',
  '',
  'const ring = (text) => asKeyRing().read(text)',
  "const ringText = () => `k1:${randomBytes(32).toString('base64url')}`",
  'const outside = () => ({ signal: new AbortController().signal, annotate: () => undefined, report: () => undefined })',
  "const CALLER = { issuer: 'https://issuer.example', subject: 'person-7', tenant: 'acme', roles: ['reader'] }",
  '',
  'const readSessions = async () => {',
  '  const readings = []',
  "  for (const protection of ['encrypted', 'signed']) {",
  '    const sessions = createSessions({ keys: ring(ringText()), protection })',
  '    const issued = await sessions.issue(CALLER, outside())',
  "    const reading = await sessions.read({ headers: { cookie: issued.cookies[0].split(';')[0] } }, outside())",
  "    readings.push([protection, reading.state, reading.state === 'valid' && reading.session.subject === CALLER.subject])",
  '  }',
  '  return readings',
  '}',
  '',
  'const verifyTokens = async () => {',
  "  const pairs = { RS256: generateKeyPairSync('rsa', { modulusLength: 2048 }), ES256: generateKeyPairSync('ec', { namedCurve: 'P-256' }) }",
  "  const keys = Object.entries(pairs).map(([alg, pair]) => ({ ...pair.publicKey.export({ format: 'jwk' }), kid: alg.toLowerCase() }))",
  '  const http = async () => ({ status: 200, body: Buffer.from(JSON.stringify({ keys })) })',
  "  const mapClaims = (claims) => ({ subject: claims.sub, tenant: 'acme', roles: [], scopes: null })",
  "  const issuer = { issuer: CALLER.issuer, audience: 'reports', jwksUri: `${CALLER.issuer}/jwks`, mapClaims }",
  '  const verifier = createTokenVerifier({ issuers: [issuer] }, { http })',
  "  const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')",
  '  const tokenOf = (alg, spoil) => {',
  '    const now = Math.floor(Date.now() / 1000)',
  "    const claims = { iss: CALLER.issuer, sub: 'workload-7', aud: 'reports', iat: now, exp: now + 300 }",
  "    const input = `${segment({ alg, kid: alg.toLowerCase(), typ: 'JWT' })}.${segment(claims)}`",
  "    const signature = sign('sha256', Buffer.from(input), { key: pairs[alg].privateKey, dsaEncoding: 'ieee-p1363' })",
  '    if (spoil) signature[0] ^= 1',
  "    return `${input}.${signature.toString('base64url')}`",
  '  }',
  '  const verdicts = []',
  "  for (const token of [tokenOf('RS256', false), tokenOf('ES256', false), tokenOf('ES256', true)]) {",
  '    const verdict = await verifier.verify(token, outside())',
  '    verdicts.push(verdict.ok ? [true, verdict.principal.subject, verdict.principal.credential.kind] : [false, verdict.code])',
  '  }',
  '  return verdicts',
  '}',
  '',
  'const forwardCaller = async () => {',
  '  const text = ringText()',
  "  const principal = { ...CALLER, credential: { kind: 'bearer', id: 'token-7', scopes: null, via: null } }",
  "  const target = '/reports/7?full=1'",
  "  const value = await createPrincipalForwarder({ keys: ring(text), audience: 'reports' }).sign(principal, { method: 'GET', target })",
  "  const gateway = requireIdentity([forwardedPrincipal({ keys: ring(text), audience: 'reports' })], { challenge: null })",
  "  const read = route('GET', '/reports/:id', guard(gateway.step, (incoming, context) => jsonResponse(200, context.principal)))",
  "  const service = await startService({ steps: [router({ read })], port: 0, host: '127.0.0.1' })",
  '  try {',
  "    const answered = await request(service.port, target, { 'forwarded-principal': value })",
  "    const elsewhere = await request(service.port, '/reports/8?full=1', { 'forwarded-principal': value })",
  "    return { status: answered.status, principal: JSON.parse(answered.body.toString('utf8')), elsewhere: elsewhere.status }",
  '  } finally {',
  '    await service.close()',
  '  }',
  '}',
  '',
  'const beginSignIn = async () => {',
  '  const asked = []',
  '  const server = createServer((incoming, response) => {',
  '    const issuer = `http://127.0.0.1:${server.address().port}`',
  '    asked.push(incoming.url)',
  "    response.writeHead(200, { 'Content-Type': 'application/json' })",
  '    response.end(',
  '      JSON.stringify({',
  '        issuer,',
  '        authorization_endpoint: `${issuer}/authorize`,',
  '        token_endpoint: `${issuer}/token`,',
  '        jwks_uri: `${issuer}/jwks`,',
  '      })',
  '    )',
  '  })',
  "  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))",
  '  try {',
  '    const issuer = `http://127.0.0.1:${server.address().port}`',
  "    const redirectUri = 'http://127.0.0.1/auth/callback'",
  "    const provider = createIdentityProvider({ issuer, clientId: 'reports', redirectUri, keys: ring(ringText()), insecure: true })",
  '    const begun = await provider.begin({}, outside())',
  '    const url = new URL(begun.url)',
  '    return {',
  '      asked,',
  '      authorize: `${url.origin}${url.pathname}` === `${issuer}/authorize`,',
  "      challenge: url.searchParams.get('code_challenge_method'),",
  '      cookies: begun.cookies.length,',
  '    }',
  '  } finally {',
  '    await new Promise((resolve) => server.close(resolve))',
  '  }',
  '}',
  '',
  "const textOf = (bytes) => Buffer.from(bytes).toString('utf8')",
  '',
  'const keepValue = async () => {',
  '  const store = memoryKeyValueStore()',
  "  await store.set('acme', 'greeting', Buffer.from('kept in memory'))",
  "  const read = await store.get('acme', 'greeting')",
  "  const taken = await store.take('acme', 'greeting')",
  "  return { read: textOf(read.value), taken: textOf(taken.value), left: await store.get('acme', 'greeting') }",
  '}',
  '',
  'const keepBlob = async () => {',
  "  const body = Buffer.from('export default 1')",
  "  const digest = createHash('sha256').update(body).digest('hex')",
  `  const blobs = directoryBlobStore({ root: join(scratch, 'blobs') }, { now: () => ${WRITTEN_AT} })`,
  "  const info = await blobs.put('acme', digest, Readable.from([body.subarray(0, 6), body.subarray(6)]))",
  "  const blob = await blobs.get('acme', digest)",
  '  return { size: info.size, createdAt: info.createdAt, read: blob.createdAt, text: textOf(await blob.bytes(64)) }',
  '}',
  '',
  'const keepAudit = async () => {',
  "  const options = { root: join(scratch, 'audit') }",
  '  const log = fileAuditLog(options)',
  '  const ids = []',
  "  for (const action of ['release.created', 'release.promoted', 'release.retired']) {",
  "    ids.push((await log.append('acme', { action, actor: null })).id)",
  '  }',
  '  const reopened = fileAuditLog(options)',
  "  const newest = await reopened.read('acme', { limit: 2 })",
  "  const older = await reopened.read('acme', { after: newest.after, limit: 2 })",
  '  const actions = (page) => page.data.map((record) => record.action)',
  '  return { ids, newest: actions(newest), after: newest.after, older: actions(older), end: older.after === undefined }',
  '}',
  '',
  'const limitRequests = async () => {',
  "  const subject = () => ({ tenant: 'my-service', key: 'caller' })",
  "  const limit = rateLimit({ name: 'smoke', store: memoryKeyValueStore(), limit: 1, perMs: 60000, subject })",
  "  const service = await startService({ steps: [limit, ...table()], port: 0, host: '127.0.0.1' })",
  '  try {',
  "    const first = await request(service.port, '/things/7', {})",
  "    const second = await request(service.port, '/things/7', {})",
  "    const wait = second.headers['retry-after']",
  '    return { first: first.status, second: second.status, retryAfter: /^[1-9][0-9]?$/.test(wait) && Number(wait) <= 60 }',
  '  } finally {',
  '    await service.close()',
  '  }',
  '}',
  '',
  'const keepText = async () => {',
  "  const store = tenantTextStore(memoryKeyValueStore(), 'my-service')",
  "  const created = await store.compareAndSet('revoked/7', null, 'first')",
  "  const again = await store.compareAndSet('revoked/7', null, 'second')",
  "  return { created, again, read: await store.get('revoked/7') }",
  '}',
  '',
  'const openSqlite = async () => {',
  "  const directory = join(scratch, 'sqlite')",
  '  mkdirSync(directory, { recursive: true })',
  '  let stores',
  '  try {',
  "    stores = openSqliteStores({ path: join(directory, 'store.db') })",
  '  } catch (error) {',
  '    return { opened: false, code: error.code, message: error.message }',
  '  }',
  "  await stores.keyValue.set('acme', 'greeting', Buffer.from('kept in a file'))",
  "  const read = await stores.keyValue.get('acme', 'greeting')",
  '  await stores.close()',
  '  rmSync(directory, { recursive: true })',
  '  return { opened: true, read: textOf(read.value), removed: !existsSync(directory) }',
  '}',
  '',
  'const attempt = (part) => part().catch((error) => ({ error: String(error && error.stack ? error.stack : error) }))',
  '',
  'const main = async () => ({',
  '  files: await attempt(serveFiles),',
  '  route: await attempt(serveRoute),',
  '  run: await attempt(runWhole),',
  '  release: await attempt(indexRelease),',
  '  turn: await attempt(turnOnce),',
  '  failure: await attempt(turnAfterFailure),',
  '  stop: await attempt(stopTurn),',
  '  aborted: await attempt(startAborted),',
  '  scheduled: await attempt(runScheduled),',
  '  list: await attempt(readList),',
  '  sessions: await attempt(readSessions),',
  '  tokens: await attempt(verifyTokens),',
  '  forwarded: await attempt(forwardCaller),',
  '  signIn: await attempt(beginSignIn),',
  '  value: await attempt(keepValue),',
  '  blob: await attempt(keepBlob),',
  '  audit: await attempt(keepAudit),',
  '  limited: await attempt(limitRequests),',
  '  text: await attempt(keepText),',
  '  sqlite: await attempt(openSqlite),',
  '})',
  '',
  'main().then(',
  '  (result) => process.stdout.write(JSON.stringify(result)),',
  '  (error) => {',
  '    process.stderr.write(String(error && error.stack ? error.stack : error))',
  '    process.exitCode = 1',
  '  }',
  ')',
  '',
]

/**
 * Lists what each part of the consumer's program is held to.
 *
 * @param encoding - The encoding the program asks the static server for
 * @returns One entry per part: its key in the program's output, what it checks, and the result it must print
 */
const partsFor = (encoding) => [
  [
    'files',
    `starts the static server on a port the system picks, serves one file as ${encoding} and revalidates it`,
    { status: 200, cacheControl: 'no-cache', embedderPolicy: 'require-corp', encoding, text: SCRIPT, revalidated: 304 },
  ],
  [
    'route',
    'loads an environment, starts a service from its values, answers one routed request and closes',
    { port: 0, host: '127.0.0.1', rooted: true, status: 200, body: '{"id":"7"}' },
  ],
  [
    'run',
    'runs a service from its started line to exit code 0 over a process handed to the runner',
    { code: 0, exits: [0], status: 200, lines: ['started', 'request', 'stopping', 'stopped', '', ''] },
  ],
  [
    'release',
    'indexes the served directory as a release and verifies it against its own manifest',
    { files: [['app.js', Buffer.byteLength(SCRIPT), createHash('sha256').update(SCRIPT).digest('hex')]], issues: [] },
  ],
  [
    'turn',
    'runs the first turn of a schedule and reports it as one line',
    { lines: ['turn schedule=smoke outcome=completed ms=N failures=0 result=idle'], completed: true },
  ],
  [
    'failure',
    'reports a turn that throws as failed and runs the next turn',
    {
      lines: [
        'turn schedule=smoke outcome=failed ms=N failures=1 failure=TypeError',
        'turn schedule=smoke outcome=completed ms=N failures=0',
      ],
      calls: 2,
    },
  ],
  [
    'stop',
    'closes a schedule during a turn that honours its signal: the turn is reported as stopped and its signal carries an AbortError',
    { lines: ['turn schedule=smoke outcome=stopped ms=N failures=0'], reasons: [[true, 'AbortError', 'schedule-ended']] },
  ],
  ['aborted', 'runs nothing for a schedule started on a signal that has already aborted', { seen: [], completed: false, stalled: false }],
  [
    'scheduled',
    'runs a service with a schedule beside its listener from its started line through a turn to exit code 0',
    {
      code: 0,
      exits: [0],
      turn: 'turn schedule=smoke outcome=completed ms=N failures=0 result=idle\n',
      lines: ['started', 'turn', 'stopping', 'stopped', '', ''],
    },
  ],
  [
    'list',
    'reads two origins from one comma-separated value and refuses a trailing comma',
    {
      read: ['https://a.example', 'https://b.example'],
      refused: true,
      expected: 'a comma-separated list, each entry an https origin (scheme, host and optional port)',
    },
  ],
  [
    'sessions',
    'issues a session over a ring read from text and reads it back as valid, encrypted and signed',
    [
      ['encrypted', 'valid', true],
      ['signed', 'valid', true],
    ],
  ],
  [
    'tokens',
    'verifies an RS256 and an ES256 token against a key set made here and refuses one whose signature was changed',
    [
      [true, 'workload-7', 'bearer'],
      [true, 'workload-7', 'bearer'],
      [false, 'token-signature'],
    ],
  ],
  [
    'forwarded',
    'reads a principal a gateway signed as the caller that went in, with the signing key named, and refuses it on another path',
    {
      status: 200,
      principal: {
        issuer: 'https://issuer.example',
        subject: 'person-7',
        tenant: 'acme',
        roles: ['reader'],
        credential: { kind: 'bearer', id: 'token-7', scopes: null, via: 'k1' },
      },
      elsewhere: 401,
    },
  ],
  [
    'signIn',
    'fetches a discovery document from a loopback server through the default HTTP client and begins a sign-in',
    { asked: ['/.well-known/openid-configuration'], authorize: true, challenge: 'S256', cookies: 1 },
  ],
  [
    'value',
    'sets a value on the memory key-value store, reads it, takes it and finds it gone',
    { read: 'kept in memory', taken: 'kept in memory', left: null },
  ],
  [
    'blob',
    'puts a blob from a stream into a directory, reads it back, and reports the whole millisecond it was written at',
    { size: 16, createdAt: WRITTEN_AT, read: WRITTEN_AT, text: 'export default 1' },
  ],
  [
    'audit',
    'appends three records to a file audit log, opens it again and reads it by cursor',
    { ids: ['1', '2', '3'], newest: ['release.retired', 'release.promoted'], after: '2', older: ['release.created'], end: true },
  ],
  [
    'limited',
    'answers the request over a rate limit with 429 and Retry-After, behind a started service',
    { first: 200, second: 429, retryAfter: true },
  ],
  ['text', 'writes a text store once from absent and refuses the second write from absent', { created: true, again: false, read: 'first' }],
  SQLITE_OPENS
    ? [
        'sqlite',
        'opens a SQLite file, writes, reads, closes and removes its directory',
        { opened: true, read: 'kept in a file', removed: true },
      ]
    : [
        'sqlite',
        'loads the SQLite entry below its floor and refuses to open with its code and its sentence',
        { opened: false, code: 'ERR_STORE_SQLITE_UNAVAILABLE', message: SQLITE_REFUSAL },
      ],
]

/**
 * Reads what the consumer's program printed.
 *
 * @param run - The finished process
 * @returns The program's result by part, or nothing by any part when the process failed or printed no JSON
 */
const resultsOf = (run) => {
  try {
    return run.status === 0 ? JSON.parse(run.stdout) : {}
  } catch {
    return {}
  }
}

const root = mkdtempSync(join(tmpdir(), 'server-smoke-'))
const failures = []

/**
 * Records a check.
 *
 * @param name - What was checked
 * @param passed - Whether it held
 * @param detail - What was seen, printed when it did not hold
 */
const check = (name, passed, detail) => {
  process.stdout.write(`${passed ? 'ok' : 'not ok'} - ${name}\n`)
  if (!passed) failures.push(`${name}: ${detail}`)
}

try {
  const manifest = JSON.parse(readFileSync(join(DIST, 'package.json'), 'utf8'))
  const declared = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })
  check('the built package declares no dependencies', declared.length === 0, declared.join(', '))

  const consumer = join(root, 'consumer')
  const site = join(consumer, 'site')
  mkdirSync(site, { recursive: true })
  mkdirSync(join(consumer, 'node_modules', '@hyperfrontend'), { recursive: true })
  writeFileSync(join(consumer, 'package.json'), '{ "name": "consumer", "version": "1.0.0", "private": true }\n')
  writeFileSync(join(site, 'app.js'), SCRIPT)
  cpSync(DIST, join(consumer, 'node_modules', '@hyperfrontend', 'server'), { recursive: true })

  for (const { kind, file, encoding, prologue } of KINDS) {
    writeFileSync(join(consumer, file), [...prologue, '', ...PROGRAM].join('\n'))
    const scratch = join(root, `scratch-${kind}`)
    mkdirSync(scratch)
    const run = spawnSync(process.execPath, [file, site, encoding, scratch], { cwd: consumer, encoding: 'utf8', timeout: 60_000 })
    const results = resultsOf(run)
    // note: A process that never ended by itself is killed at the timeout and has a signal where its status would be.
    const ending = `${run.status ?? run.signal} ${run.stderr || run.stdout}`
    for (const [part, name, expected] of partsFor(encoding)) {
      const seen = JSON.stringify(results[part])
      check(`${kind} ${name}`, seen === JSON.stringify(expected), seen ?? ending)
    }
  }
} finally {
  // why: on Windows a child that ran in this directory can hold it for a moment after it ended, and a smoke whose checks passed must not fail on tidying up; what stays is in the temporary directory
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch (error) {
    process.stderr.write(`could not remove ${root}: ${error instanceof Error ? error.message : String(error)}\n`)
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.join('\n')}\n`)
  process.exitCode = 1
}
