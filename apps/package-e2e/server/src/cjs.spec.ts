/**
 * CJS (CommonJS) E2E tests for `@hyperfrontend/server`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks: every entry loads the way a consumer's `require` sees it, and the installed package
 * starts its static server on a port the operating system picks and serves a file from the consumer's directory.
 * The store entries are loaded the same way: a value is kept in memory, and in a SQLite file that is opened and closed.
 */

'use strict'

const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { before } = require('node:test')
const { describe, it, expect } = require('@hyperfrontend/testing')
const { usePackedConsumer } = require('@hyperfrontend/testing/consumer')
const { useTempDir } = require('@hyperfrontend/testing/fs')

/** A script long enough to cross the compression threshold. */
const SCRIPT = `module.exports = [\n${"  'a row the compressor folds into the one before it',\n".repeat(40)}]\n`

/** The site the installed server serves. */
const SITE = { 'site/app.js': SCRIPT }

/**
 * Hashes a text the way a release manifest records a file, independently of the package under test.
 *
 * @param content - The text of a file.
 * @returns The SHA-256 of its UTF-8 bytes, in lowercase hexadecimal.
 */
const sha256 = (content) => createHash('sha256').update(content).digest('hex')

/** A release directory the installed manifest entry indexes, and a second copy for the case that changes a file after indexing it. */
const RELEASES = {
  'release/index.mjs': 'abc',
  'release/assets/app.css': 'body{}',
  'tampered/index.mjs': 'abc',
  'tampered/assets/app.css': 'body{}',
}

/** The manifest of either copy as it was written. */
const MANIFEST = {
  schema: 1,
  name: '@acme/clock-shell',
  version: '1.4.0',
  files: [
    { path: 'assets/app.css', size: 6, sha256: sha256('body{}') },
    { path: 'index.mjs', size: 3, sha256: sha256('abc') },
  ],
}

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

before(() => consumer.writeTree(SITE))

before(() => consumer.writeTree(RELEASES))

describe('@hyperfrontend/server CJS', () => {
  const scratch = useTempDir()

  it('requires every export entry', () => {
    expect(consumer.entries('require').filter((entry) => !entry.ok)).toEqual([])
  })

  it('exports the kernel functions from the main entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'addressPort',
      'buildCompressionStep',
      'buildServeSteps',
      'chain',
      'closeServer',
      'confineDecodedPath',
      'contentTypeFor',
      'cors',
      'createServeListener',
      'createStaticHandler',
      'decodeRequestPath',
      'defineService',
      'directoryLocation',
      'formatEvent',
      'guard',
      'headerRules',
      'headerValue',
      'health',
      'httpError',
      'isHttpError',
      'jsonResponse',
      'listen',
      'negotiateEncoding',
      'plainResponse',
      'readiness',
      'requestPath',
      'resolveRetryPolicy',
      'retryDelayMs',
      'route',
      'router',
      'runService',
      'runSteps',
      'sealServiceBuild',
      'serveFile',
      'startSchedule',
      'startService',
      'startStaticServer',
      'staticFiles',
      'waitForShutdown',
    ])
  })

  it('exports the environment functions from the environment entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/environment')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'asCorsOrigin',
      'asDuration',
      'asList',
      'asOrigin',
      'asPort',
      'asSecret',
      'asText',
      'asUrl',
      'defineEnvironment',
      'optional',
      'required',
    ])
  })

  it('exports the identity functions from the identity entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/identity')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'actor',
      'ambientOrigin',
      'asIssuer',
      'asKeyRing',
      'bearerToken',
      'claimText',
      'createIdentityProvider',
      'createPrincipalForwarder',
      'createSessions',
      'createTokenVerifier',
      'credentialKey',
      'forwardedPrincipal',
      'identityKey',
      'optionalIdentity',
      'pinnedClaimMapper',
      'registryToken',
      'requireIdentity',
      'requireRole',
      'requireScope',
      'serviceKey',
      'sessionCookie',
      'sessionRoutes',
    ])
  })

  it('exports the policy functions from the policy entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/policy')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'applyHeaderRules',
      'checkEmbedders',
      'checkPermissionsPolicy',
      'checkServeConfig',
      'contentSecurityPolicy',
      'crossOriginIsolation',
      'defineServeConfig',
      'embedders',
      'expandHeaderPolicy',
      'frameAncestors',
      'frameAncestorsOf',
      'immutableAssets',
      'isolationRules',
      'matchesEveryPath',
      'nosniff',
      'permissionsPolicy',
      'permitsEveryOrigin',
      'referrerPolicy',
      'strictTransportSecurity',
      'validateHeaderRule',
      'validateServeConfig',
    ])
  })

  it('exports the shield functions from the shield entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/shield')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'addressKey',
      'compileExclusions',
      'connectShield',
      'createLocalExclusions',
      'defineReasons',
      'describeExclusion',
      'excludedClients',
      'exclusionUntil',
      'findSignature',
      'isPublicAddress',
      'keepableText',
      'localShield',
      'openShield',
      'parseRange',
      'rangeCovers',
      'rangeHolds',
      'readSnapshot',
      'reportRefusals',
      'shieldVariables',
      'subjectRange',
      'tripwire',
    ])
  })

  it('exports the line functions from the lines entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/lines')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual(['lineVariables', 'openLines', 'shipLines'])
  })

  it('exports the two steps of the forward entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/forward')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual(['byHost', 'forward'])
  })

  it('forwards a chunked upload by its host to an upstream that reads the client at one hop for the gateway', () => {
    const forwarded = consumer.run(
      async () => {
        const { createHash, timingSafeEqual } = require('node:crypto')
        const { request } = require('node:http')
        const { jsonResponse, route, router, startService } = require('@hyperfrontend/server')
        const { asSecret } = require('@hyperfrontend/server/environment')
        const { byHost, forward } = require('@hyperfrontend/server/forward')
        const KEY = 'gateway-key-'.repeat(4)
        const digestOf = (text) => createHash('sha256').update(text).digest()
        const gatewayDigest = digestOf(KEY)
        const isGatewayKey = (presented) => typeof presented === 'string' && timingSafeEqual(digestOf(presented), gatewayDigest)
        const upstream = await startService({
          port: 0,
          host: '127.0.0.1',
          trustedProxyHops: (headers) => (isGatewayKey(headers['x-gateway-key']) ? 1 : 0),
          steps: [
            router({
              echo: route('POST', '/echo', async (incoming, context) =>
                jsonResponse(200, {
                  digest: createHash('sha256')
                    .update(await incoming.body.bytes(2 * 1048576))
                    .digest('hex'),
                  host: incoming.headers.host,
                  forwardedFor: incoming.headers['x-forwarded-for'],
                  apiKey: incoming.headers['x-api-key'],
                  expect: incoming.headers.expect,
                  client: context.client.address,
                })
              ),
            }),
          ],
        })
        const gateway = await startService({
          port: 0,
          host: '127.0.0.1',
          trustedProxyHops: 1,
          steps: [
            byHost({
              'api.example': forward({
                origin: `http://127.0.0.1:${upstream.port}`,
                name: 'api',
                key: asSecret({ minLength: 32 }).read(KEY),
                keyHeader: 'x-gateway-key',
              }),
            }),
          ],
        })
        const call = (method, headers, chunks) =>
          new Promise((resolve, reject) => {
            const outgoing = request(
              { host: '127.0.0.1', port: gateway.port, method, path: '/echo', agent: false, headers },
              (response) => {
                const received = []
                response.on('data', (chunk) => received.push(chunk))
                response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(received).toString('utf8') }))
              }
            )
            outgoing.on('error', reject)
            for (let index = 0; index < chunks; index += 1) {
              outgoing.write(Buffer.alloc(65536, 'Z'))
            }
            outgoing.end()
          })
        try {
          const upload = await call(
            'POST',
            { host: 'api.example', 'x-forwarded-for': '198.51.100.1, 203.0.113.5', 'x-api-key': 'client-key' },
            16
          )
          const other = await call('GET', { host: 'other.example' }, 0)
          const echoed = JSON.parse(upload.text)
          return { status: upload.status, ...echoed, host: echoed.host.replace(String(upstream.port), '<port>'), other: other.status }
        } finally {
          await gateway.close()
          await upstream.close()
        }
      },
      { kind: 'require' }
    )
    expect(forwarded).toEqual({
      status: 200,
      digest: createHash('sha256').update(Buffer.alloc(1048576, 'Z')).digest('hex'),
      host: '127.0.0.1:<port>',
      forwardedFor: '203.0.113.5',
      apiKey: 'client-key',
      expect: '100-continue',
      client: '203.0.113.5',
      other: 404,
    })
  })

  it('exports the store functions from the store entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/store')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual([
      'directoryBlobStore',
      'fileAuditLog',
      'isStoreError',
      'memoryAuditLog',
      'memoryBlobStore',
      'memoryJobQueue',
      'memoryKeyValueStore',
      'memoryLineStore',
      'memoryMetadataStore',
      'rateLimit',
      'storeError',
      'storeLease',
      'storeMemory',
      'tenantTextStore',
      'typedCollection',
    ])
  })

  it('exports the two functions of the SQLite entry', () => {
    const names = consumer.run(
      () => {
        const entry = require('@hyperfrontend/server/store/sqlite')
        return Object.keys(entry)
          .filter((name) => typeof entry[name] === 'function')
          .sort()
      },
      { kind: 'require' }
    )
    expect(names).toEqual(['openSqliteLineStore', 'openSqliteStores'])
  })

  it('expands a header policy into ordered rules and folds them for a path', () => {
    const lines = consumer.run(
      () => {
        const { applyHeaderRules, expandHeaderPolicy, immutableAssets } = require('@hyperfrontend/server/policy')
        const rules = expandHeaderPolicy({
          embedders: ["'self'", 'https://host.example'],
          permissionsPolicy: { camera: [], geolocation: ['self'] },
          isolation: 'require-corp',
          headers: [immutableAssets('/assets/')],
        })
        return Object.entries(applyHeaderRules(rules, '/assets/app.js')).map(([name, value]) => `${name}: ${value}`)
      },
      { kind: 'require' }
    )
    expect(lines).toEqual([
      "Content-Security-Policy: frame-ancestors 'self' https://host.example",
      'Permissions-Policy: camera=(), geolocation=(self)',
      'Cross-Origin-Opener-Policy: same-origin',
      'Cross-Origin-Embedder-Policy: require-corp',
      'Cross-Origin-Resource-Policy: cross-origin',
      'Cache-Control: public, max-age=31536000, immutable',
    ])
  })

  it('refuses a header policy with every problem on a line of its own', () => {
    const message = consumer.run(
      () => {
        const { expandHeaderPolicy } = require('@hyperfrontend/server/policy')
        try {
          expandHeaderPolicy({ embedders: ['*'], permissionsPolicy: { camera: ["'self'"] } })
          return null
        } catch (error) {
          return error.message
        }
      },
      { kind: 'require' }
    )
    expect(message).toBe(
      [
        'embedders[0] permits every origin: name each host instead of a bare "*", a scheme on its own or a "*" host.',
        'permissionsPolicy["camera"][0] is quoted: write self without quotes, and an empty array in place of \'none\'.',
      ].join('\n')
    )
  })

  it('serves a file with its expanded header policy and gzip encoding on a port the system picks', () => {
    const served = consumer.run(
      async (root) => {
        const { get } = require('node:http')
        const { gunzipSync } = require('node:zlib')
        const { startStaticServer } = require('@hyperfrontend/server')
        const { expandHeaderPolicy } = require('@hyperfrontend/server/policy')
        const server = await startStaticServer({
          root,
          port: 0,
          host: '127.0.0.1',
          log: false,
          headers: expandHeaderPolicy({
            embedders: [],
            isolation: 'credentialless',
            headers: [{ suffix: '.js', headers: { 'Cache-Control': 'no-cache' } }],
          }),
        })
        try {
          return await new Promise((resolve, reject) => {
            const options = { host: '127.0.0.1', port: server.port, path: '/app.js', agent: false, headers: { 'accept-encoding': 'gzip' } }
            get(options, (response) => {
              const chunks = []
              response.on('data', (chunk) => chunks.push(chunk))
              response.on('end', () =>
                resolve({
                  status: response.statusCode,
                  cacheControl: response.headers['cache-control'],
                  embedderPolicy: response.headers['cross-origin-embedder-policy'],
                  framing: response.headers['content-security-policy'],
                  frameOptions: response.headers['x-frame-options'],
                  contentEncoding: response.headers['content-encoding'],
                  text: gunzipSync(Buffer.concat(chunks)).toString('utf8'),
                })
              )
            }).on('error', reject)
          })
        } finally {
          await server.close()
        }
      },
      { kind: 'require', args: join(consumer.path, 'site') }
    )
    expect(served).toEqual({
      status: 200,
      cacheControl: 'no-cache',
      embedderPolicy: 'credentialless',
      framing: "frame-ancestors 'none'",
      frameOptions: 'DENY',
      contentEncoding: 'gzip',
      text: SCRIPT,
    })
  })

  it('creates, serializes, parses and verifies a release from the packed entry', () => {
    const release = consumer.run(
      (root) => {
        const { writeFileSync } = require('node:fs')
        const { join } = require('node:path')
        const {
          RELEASE_MANIFEST_FILENAME,
          createReleaseManifest,
          parseReleaseManifest,
          releaseManifestDigest,
          serializeReleaseManifest,
          verifyRelease,
        } = require('@hyperfrontend/server/manifest')
        const source = join(root, RELEASE_MANIFEST_FILENAME)
        const text = serializeReleaseManifest(createReleaseManifest({ root, name: '@acme/clock-shell', version: '1.4.0' }))
        writeFileSync(source, text)
        const manifest = parseReleaseManifest(text, source)
        return { manifest, digest: releaseManifestDigest(text), issues: verifyRelease(root, manifest) }
      },
      { kind: 'require', args: join(consumer.path, 'release') }
    )
    expect(release).toEqual({ manifest: MANIFEST, digest: sha256(`${JSON.stringify(MANIFEST, null, 2)}\n`), issues: [] })
  })

  it('reports a tampered file', () => {
    const issues = consumer.run(
      (root) => {
        const { writeFileSync } = require('node:fs')
        const { join } = require('node:path')
        const { createReleaseManifest, verifyRelease } = require('@hyperfrontend/server/manifest')
        const manifest = createReleaseManifest({ root, name: '@acme/clock-shell', version: '1.4.0' })
        writeFileSync(join(root, 'index.mjs'), 'abd')
        return verifyRelease(root, manifest)
      },
      { kind: 'require', args: join(consumer.path, 'tampered') }
    )
    expect(issues).toEqual([{ code: 'file-sha256-mismatch', path: 'index.mjs', message: 'index.mjs does not have the listed SHA-256.' }])
  })

  it('sets and gets a value on the memory key-value store', () => {
    const text = consumer.run(
      async () => {
        const { memoryKeyValueStore } = require('@hyperfrontend/server/store')
        const store = memoryKeyValueStore()
        await store.set('acme', 'greeting', new TextEncoder().encode('kept in memory'))
        const entry = await store.get('acme', 'greeting')
        return entry === null ? null : new TextDecoder().decode(entry.value)
      },
      { kind: 'require' }
    )
    expect(text).toBe('kept in memory')
  })

  it('opens a SQLite file in a temporary directory, writes, reads, closes and removes the directory', () => {
    const outcome = consumer.run(
      async (root) => {
        const { existsSync, rmSync } = require('node:fs')
        const { join } = require('node:path')
        const { openSqliteStores } = require('@hyperfrontend/server/store/sqlite')
        const stores = openSqliteStores({ path: join(root, 'store.db') })
        await stores.keyValue.set('acme', 'greeting', new TextEncoder().encode('kept in a file'))
        const entry = await stores.keyValue.get('acme', 'greeting')
        await stores.close()
        // why: the directory goes right after the close and without a retry, which is what a closed file must allow on every platform
        rmSync(root, { recursive: true })
        return { text: entry === null ? null : new TextDecoder().decode(entry.value), removed: !existsSync(root) }
      },
      { kind: 'require', args: scratch.path }
    )
    expect(outcome).toEqual({ text: 'kept in a file', removed: true })
  })
})
