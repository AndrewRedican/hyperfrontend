/**
 * Packed-tarball CLI E2E tests for the `@hyperfrontend/features` `hf` bin.
 * Drives the installed bin the way a consumer does: `hf --help`, a real
 * `hf dev` server held open until SIGINT, a real `hf build` producing a
 * self-contained shell tarball, and a real `hf serve` answering directory
 * URLs, header rules, compression, and conditional teardown over HTTP.
 */

import type { ChildProcess } from 'node:child_process'
import type { TempDir } from '@hyperfrontend/testing/fs'
import type { ChildExit } from '@hyperfrontend/testing/process'
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, join, posix, sep } from 'node:path'
import { before as beforeAll, after as afterAll, it as nodeIt } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { describe, it, expect } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal, shimCommand } from '@hyperfrontend/testing/process'
import { builtWidget, expectedWidget, recordWidget } from './support/widget-digests'

const require = createRequire(import.meta.url)

// note: 90s covers the dev-server flow (spawn, poll past 3s, SIGINT, teardown) with slack for slow CI hosts.
const DEV_SUITE_TIMEOUT = 90000

// note: 10 minutes: `hf build` runs a real rollup bundle plus a tsc declaration pass over the installed SDK.
const BUILD_SUITE_TIMEOUT = 600000

/**
 * Resolves the absolute path of the installed `hf` bin from the packed tarball.
 *
 * @returns The absolute bin path.
 */
function resolveHfBin(): string {
  const pkg = require('@hyperfrontend/features/package.json')
  const packageDir = dirname(require.resolve('@hyperfrontend/features/package.json'))
  return join(packageDir, pkg.bin['hf'] as string)
}

/**
 * Fetches a URL and resolves with its status code and body, or rejects on a connection error.
 *
 * @param url - The URL to fetch.
 * @returns The response status code and body text.
 */
function fetchUrl(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = get(url, (response) => {
      let body = ''
      response.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8')
      })
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
    })
    request.on('error', reject)
  })
}

/**
 * Resolves after the given delay.
 *
 * @param ms - Milliseconds to wait.
 * @returns A promise resolved after the delay.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Polls a URL until it responds or the deadline passes.
 *
 * @param url - The URL to poll.
 * @param timeoutMs - How long to keep trying.
 * @returns The first successful response.
 */
async function waitForUrl(url: string, timeoutMs: number): Promise<{ status: number; body: string }> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown = new Error(`No response from ${url}`)
  while (Date.now() < deadline) {
    try {
      return await fetchUrl(url)
    } catch (error) {
      lastError = error
      await delay(150)
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/** A command line that is running and answering. */
interface StartedCli {
  /** The process. */
  readonly child: ChildProcess
  /** The ports it was given, in the order they were asked for. */
  readonly ports: readonly number[]
  /** Reads everything the process has written so far, on both streams. */
  readonly output: () => string
}

/** How many times a start is tried, each on ports of its own, before the suite gives up. */
const START_ATTEMPTS = 3

/** What Node prints when the operating system refuses a bind: the port is reserved, or something else holds it. */
const REFUSED_BIND = /listen E(ACCES|ADDRINUSE)/

/**
 * Asks the operating system for ports nothing holds, bound the way the command line binds its
 * own: on every interface. A port picked blindly can lie in a range the system reserves or be in
 * use, which it refuses with EACCES or EADDRINUSE; a port the system hands out is neither.
 *
 * @param count - How many ports to ask for.
 * @returns That many distinct ports, each free when this resolves.
 */
async function findFreePorts(count: number): Promise<number[]> {
  const probes = Array.from({ length: count }, () => createServer())
  try {
    // why: Every probe stays bound until all have answered, so no two of them are handed the same port.
    return await Promise.all(
      probes.map(
        (probe) =>
          new Promise<number>((resolve, reject) => {
            probe.once('error', reject)
            probe.listen(0, () => resolve((probe.address() as AddressInfo).port))
          })
      )
    )
  } finally {
    await Promise.all(probes.map((probe) => new Promise<void>((resolve) => probe.close(() => resolve()))))
  }
}

/**
 * Starts a command line on ports the operating system handed out and waits until its output says
 * it is ready. A start whose bind is refused all the same, because the port was taken between the
 * probe and the bind, is tried again on new ports; any other early exit fails at once with what
 * the process printed, instead of after the full wait.
 *
 * @param portCount - How many ports the command line listens on.
 * @param start - Spawns the command line on the ports it is given.
 * @param isReady - Whether the output collected so far shows the servers are up.
 * @param timeoutMs - How long one attempt may take to become ready.
 * @returns The process, its ports and a reader of its output.
 */
async function startOnFreePorts(
  portCount: number,
  start: (ports: readonly number[]) => ChildProcess,
  isReady: (output: string) => boolean,
  timeoutMs: number
): Promise<StartedCli> {
  let lastOutput = ''
  for (let attempt = 1; attempt <= START_ATTEMPTS; attempt += 1) {
    const ports = await findFreePorts(portCount)
    const child = start(ports)
    let output = ''
    let closed = false
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    // why: 'close' fires after both streams have ended, so the output is complete by then.
    child.once('close', () => {
      closed = true
    })
    const deadline = Date.now() + timeoutMs
    while (!isReady(output) && !closed && !REFUSED_BIND.test(output) && Date.now() < deadline) {
      await delay(100)
    }
    if (isReady(output)) {
      return { child, ports, output: () => output }
    }
    if (!closed) {
      child.kill('SIGKILL')
    }
    lastOutput = output
    if (!REFUSED_BIND.test(output)) {
      throw new Error(`${closed ? 'The CLI exited before it was ready' : 'Timed out waiting for CLI output'}. Collected so far:\n${output}`)
    }
  }
  throw new Error(`The CLI could not bind its ports in ${START_ATTEMPTS} attempts. The last one printed:\n${lastOutput}`)
}

/**
 * Recursively lists every file under a directory as relative paths.
 *
 * @param dir - The directory to walk.
 * @returns Relative paths of all contained files.
 */
function listFilesRecursively(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath.slice(dir.length + 1) || '', entry.name))
}

/** One file of a release manifest, as `hf build` writes it. */
interface WrittenReleaseFile {
  /** Path below the package root, "/" separated. */
  readonly path: string
  /** Length in bytes. */
  readonly size: number
  /** SHA-256 of the bytes, in lowercase hexadecimal. */
  readonly sha256: string
}

/** The release manifest `hf build` writes, read as plain JSON and measured with `node:crypto` so nothing of the code that wrote it judges it. */
interface WrittenRelease {
  /** The schema number. */
  readonly schema: number
  /** The shell package's name. */
  readonly name: string
  /** The shell package's version. */
  readonly version: string
  /** Every file of the package but the manifest. */
  readonly files: readonly WrittenReleaseFile[]
}

/** File name of the release manifest at the root of a built shell. */
const RELEASE_MANIFEST = 'hf-release.json'

describe('@hyperfrontend/features hf CLI', () => {
  const hfBin = resolveHfBin()

  describe('hf --help', () => {
    it('exits 0 and prints usage', () => {
      // how: execFileSync throws on a non-zero exit code, so a clean return asserts exit 0.
      const output = execFileSync('node', [hfBin, '--help'], { encoding: 'utf8' })
      expect(output).toContain('Usage: hf <command>')
    })
  })

  describe('hf dev', () => {
    let scratch: TempDir
    let child: ChildProcess | undefined
    let appUrl = ''
    let firstResponse: { status: number; body: string } | undefined
    let aliveAfterThreeSeconds: { running: boolean; status: number } | undefined
    let exit: ChildExit | undefined

    beforeAll(
      async () => {
        scratch = createTempDir({ prefix: 'hf-dev-e2e-' })
        mkdirSync(join(scratch.path, 'app'))
        writeFileSync(join(scratch.path, 'app', 'index.html'), '<!doctype html><html><body>dummy-app-ok</body></html>\n')
        const started = await startOnFreePorts(
          2,
          ([appPort, debugPort]) => {
            writeFileSync(
              join(scratch.path, 'hf-dev.config.json'),
              `${JSON.stringify({ apps: [{ name: 'dummy-app', outputDir: './app', port: appPort }] }, null, 2)}\n`
            )
            return spawn('node', [hfBin, 'dev', '--port', String(debugPort)], {
              cwd: scratch.path,
              detached: true,
              stdio: ['ignore', 'pipe', 'pipe'],
            })
          },
          (collected) => collected.includes('dummy-app → ') && collected.includes('Debug UI: '),
          30000
        )
        child = started.child
        const match = started.output().match(/dummy-app → (\S+)/)
        appUrl = match ? match[1] : ''
        firstResponse = await waitForUrl(appUrl, 10000)

        // why: The regression being pinned is the dev command exiting right after startup; the server must still answer past the three-second mark.
        await delay(3200)
        const probe = await fetchUrl(appUrl)
        aliveAfterThreeSeconds = { running: child.exitCode === null, status: probe.status }

        exit = await sendSignal(child, 'SIGINT')
      },
      { timeout: DEV_SUITE_TIMEOUT }
    )

    afterAll(() => {
      if (child !== undefined && child.exitCode === null) {
        child.kill('SIGKILL')
      }
      scratch.remove()
    })

    it('prints the running app URL', () => {
      expect(appUrl).toMatch(/^http:\/\/localhost:\d+\/$/)
    })

    it('serves the app directory over HTTP', () => {
      expect(firstResponse).toEqual(expect.objectContaining({ status: 200, body: expect.stringContaining('dummy-app-ok') }))
    })

    it('stays alive and keeps serving past three seconds', () => {
      expect(aliveAfterThreeSeconds).toEqual({ running: true, status: 200 })
    })

    it('exits cleanly on SIGINT', () => {
      expect(exit).toEqual(cleanSignalExit('SIGINT'))
    })
  })

  describe('hf build', () => {
    let scratch: TempDir
    let outDir: string
    let result: { status: number | null; stderr: string; stdout: string } | undefined
    let outFiles: string[] = []
    let release: WrittenRelease | undefined
    let rebuiltRelease = ''

    beforeAll(
      () => {
        scratch = createTempDir({ prefix: 'hf-build-e2e-' })
        outDir = join(scratch.path, 'out')
        // why: The builder resolves the SDK and the tsc binary from the consumer's node_modules; linking this e2e project's install makes the scratch dir a real consumer of the packed tarball.
        // why: a junction links a directory on Windows without the symlink privilege, and the type is ignored on POSIX.
        symlinkSync(join(import.meta.dirname, '..', 'node_modules'), join(scratch.path, 'node_modules'), 'junction')
        writeFileSync(
          join(scratch.path, 'feature.config.json'),
          // why: A strict subset of the display modes is the case that used to emit a shell its own declaration pass could not compile, so the fixture declares one to keep that path exercised by a real build.
          `${JSON.stringify({ name: 'e2e-widget', version: '0.0.1', contract: './widget.contract.ts', url: 'http://localhost:4300/', display: { modes: ['embedded', 'dialog'] } }, null, 2)}\n`
        )
        writeFileSync(
          join(scratch.path, 'widget.contract.ts'),
          `const contract = {
  emitted: [
    {
      type: 'tick',
      description: 'Time snapshot the feature streams to its host.',
      schema: { type: 'object', properties: { epochMs: { type: 'number' } }, required: ['epochMs'] },
    },
  ],
  accepted: [{ type: 'ping', description: 'Liveness probe the host sends to the feature.' }],
}

export default contract
`
        )

        const buildInto = (out: string) =>
          spawnSync('node', [hfBin, 'build', '--protocol', 'v3', '--out', out], {
            cwd: scratch.path,
            encoding: 'utf8',
            // why: The hook runs two builds, so each may take half of what the hook allows less its slack.
            timeout: (BUILD_SUITE_TIMEOUT - 30000) / 2,
            env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
          })
        const spawned = buildInto(outDir)
        result = { status: spawned.status, stderr: spawned.stderr ?? '', stdout: spawned.stdout ?? '' }
        if (spawned.status === 0) {
          outFiles = listFilesRecursively(outDir)
          release = JSON.parse(readFileSync(join(outDir, RELEASE_MANIFEST), 'utf8')) as WrittenRelease
          // why: A second build of the untouched feature stages under another process id, so equal manifest bytes show that nothing of one run reaches the package.
          const again = buildInto(join(scratch.path, 'out-again'))
          rebuiltRelease = again.status === 0 ? readFileSync(join(scratch.path, 'out-again', RELEASE_MANIFEST), 'utf8') : again.stderr
        }
      },
      { timeout: BUILD_SUITE_TIMEOUT }
    )

    afterAll(() => {
      scratch.remove()
    })

    it('exits 0', () => {
      expect(result).toEqual(expect.objectContaining({ status: 0 }))
    })

    it('emits compiled JavaScript into the out directory', () => {
      expect(outFiles).toEqual(expect.arrayContaining([expect.stringMatching(/\.[cm]js$/)]))
    })

    it('emits TypeScript declarations into the out directory', () => {
      expect(outFiles).toEqual(expect.arrayContaining([expect.stringMatching(/\.d\.ts$/)]))
    })

    it('packs the shell into a tarball', () => {
      expect(outFiles).toEqual(expect.arrayContaining([expect.stringMatching(/\.tgz$/)]))
    })

    it('publishes a root export resolving to the built entry in every format', () => {
      const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8')) as { exports?: Record<string, unknown> }
      expect(manifest.exports?.['.']).toEqual({ types: './index.d.ts', import: './index.mjs', require: './index.cjs' })
    })

    it('emits JavaScript free of raw `import type` statements', () => {
      const withImportType = outFiles
        .filter((file) => /\.[cm]js$/.test(file))
        .filter((file) => readFileSync(join(outDir, file), 'utf8').includes('import type'))
      expect(withImportType).toEqual([])
    })

    it('narrows the declared display modes in the emitted declarations', () => {
      // note: The first emitted declaration is read into a list, so a build that emitted none fails here as an empty list.
      const declarations = outFiles
        .filter((file) => file.endsWith('.d.ts'))
        .slice(0, 1)
        .map((file) => readFileSync(join(outDir, file), 'utf8'))
      expect(declarations).toEqual([expect.stringContaining("export type FeatureDisplayMode = 'embedded' | 'dialog'")])
    })

    it('writes a release manifest into the out directory', () => {
      expect(outFiles).toEqual(expect.arrayContaining([RELEASE_MANIFEST]))
    })

    it('names the shell package and version', () => {
      expect(release).toEqual(expect.objectContaining({ schema: 1, name: 'e2e-widget-shell', version: '0.0.1' }))
    })

    it('stores the manifest in canonical form', () => {
      // how: Rebuilding the value member by member in schema order makes a stray member or another order show up as different text.
      const files = (release?.files ?? []).map((file) => ({ path: file.path, size: file.size, sha256: file.sha256 }))
      const canonical = { schema: release?.schema, name: release?.name, version: release?.version, files }
      expect(readFileSync(join(outDir, RELEASE_MANIFEST), 'utf8')).toBe(`${JSON.stringify(canonical, null, 2)}\n`)
    })

    it('rebuilds the unchanged feature to the same release manifest bytes', () => {
      expect(rebuiltRelease).toBe(readFileSync(join(outDir, RELEASE_MANIFEST), 'utf8'))
    })

    nodeIt('builds the fixed widget to the files it must list and records their digests for the platforms to be compared', (t) => {
      const built = builtWidget(release?.files ?? [], outDir)
      t.diagnostic(`${RELEASE_MANIFEST} sha256 on ${process.platform}: ${built.digest}`)
      release?.files.forEach((file) => t.diagnostic(`  ${file.sha256}  ${file.path}`))
      // why: No platform's bytes are written down here: each leg hands its own to the pipeline, which fails the run when two legs differ.
      recordWidget(built)
      expect(built).toEqual(expectedWidget(outDir))
    })

    describe('installed into an isolated consumer', () => {
      let consumer: TempDir
      let installed = ''

      beforeAll(
        () => {
          const tarball = outFiles.find((file) => file.endsWith('.tgz'))
          consumer = createTempDir({ prefix: 'hf-shell-consumer-' })
          writeFileSync(
            join(consumer.path, 'package.json'),
            `${JSON.stringify({ name: 'shell-consumer', private: true, type: 'module' })}\n`
          )
          // why: The consumer gets the packed tarball and nothing else, no SDK and no linked node_modules, so every import below resolves through the shell's own published exports map the way it does for an external install.
          const npm = shimCommand('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', join(outDir, tarball as string)])
          execFileSync(npm.file, npm.args, { cwd: consumer.path, stdio: 'pipe', shell: npm.shell })
          installed = join(consumer.path, 'node_modules', 'e2e-widget-shell')
          writeFileSync(
            join(consumer.path, 'consumer.ts'),
            `import { createFeatureShell } from 'e2e-widget-shell'
import type { FeatureDisplayMode, FeatureShellHandle, FeatureShellOptions } from 'e2e-widget-shell'

const options: FeatureShellOptions = { container: '#widget' }
const mode: FeatureDisplayMode = 'dialog'
export const shell: FeatureShellHandle = createFeatureShell(options)
export { mode }
`
          )
        },
        { timeout: 120000 }
      )

      afterAll(() => {
        consumer.remove()
      })

      it('imports createFeatureShell from the package root as ESM', () => {
        const output = execFileSync(
          'node',
          ['--input-type=module', '-e', "const m = await import('e2e-widget-shell'); process.stdout.write(typeof m.createFeatureShell)"],
          {
            cwd: consumer.path,
            encoding: 'utf8',
          }
        )
        expect(output).toBe('function')
      })

      it('requires createFeatureShell from the package root as CommonJS', () => {
        const output = execFileSync(
          'node',
          ['--input-type=commonjs', '-e', "process.stdout.write(typeof require('e2e-widget-shell').createFeatureShell)"],
          {
            cwd: consumer.path,
            encoding: 'utf8',
          }
        )
        expect(output).toBe('function')
      })

      it('typechecks the documented root import and its types under nodenext resolution', () => {
        const checked = spawnSync(
          'node',
          [
            require.resolve('typescript/bin/tsc'),
            '--noEmit',
            '--strict',
            '--module',
            'nodenext',
            '--moduleResolution',
            'nodenext',
            '--lib',
            'es2022,dom',
            'consumer.ts',
          ],
          { cwd: consumer.path, encoding: 'utf8' }
        )
        expect({ status: checked.status, output: checked.stdout }).toEqual({ status: 0, output: '' })
      })

      it('ships the release manifest in the tarball', () => {
        expect(readFileSync(join(installed, RELEASE_MANIFEST), 'utf8')).toBe(readFileSync(join(outDir, RELEASE_MANIFEST), 'utf8'))
      })

      it('lists every installed file but the manifest', () => {
        const present = listFilesRecursively(installed).map((file) => file.split(sep).join(posix.sep))
        expect(release?.files.map((file) => file.path)).toEqual(present.filter((file) => file !== RELEASE_MANIFEST).sort())
      })

      it('records the SHA-256 of every installed file', () => {
        const measured = (release?.files ?? []).map((file) => {
          const bytes = readFileSync(join(installed, file.path))
          return { path: file.path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
        })
        expect(release?.files).toEqual(measured)
      })
    })
  })
})

// note: 90s covers the static-server flow (spawn, a round of probes, poll past 3s, SIGINT, teardown) with slack for slow CI hosts.
const SERVE_SUITE_TIMEOUT = 90000

// note: ~4.4KB of repeated JS keeps the asset comfortably above the server's 1KB compression threshold while staying byte-for-byte comparable after decompression.
const BIG_JS_BODY = 'export const filler = "hf-serve-e2e-0123456789abcdef";\n'.repeat(80)

/**
 * Fetches a URL with optional request headers and resolves with the raw
 * response: status, headers, and body bytes. Never follows redirects, so a
 * 301 answer surfaces its status and `Location` instead of the target page.
 *
 * @param url - The URL to fetch.
 * @param headers - Request headers to send.
 * @returns The response status, headers, and raw body bytes.
 */
function fetchRawUrl(
  url: string,
  headers: OutgoingHttpHeaders = {}
): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const request = get(url, { headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', reject)
  })
}

describe('hf serve', () => {
  const hfBin = resolveHfBin()

  let scratch: TempDir
  let siteDir = ''
  let servePort = 0
  let child: ChildProcess | undefined
  let cliOutput: () => string = () => ''
  let firstResponse: { status: number; body: string } | undefined
  let rootHeaders: IncomingHttpHeaders | undefined
  let widgetResponse: { status: number; body: string } | undefined
  let unslashedWidget: { status: number; location: string | undefined } | undefined
  let bigJsResponse: { status: number; encoding: string | undefined; body: Buffer } | undefined
  let configResponse: { status: number; body: string } | undefined
  let aliveAfterThreeSeconds: { running: boolean; status: number } | undefined
  let exit: ChildExit | undefined

  beforeAll(
    async () => {
      scratch = createTempDir({ prefix: 'hf-serve-e2e-' })
      siteDir = join(scratch.path, 'site')
      mkdirSync(join(siteDir, 'widget'), { recursive: true })
      writeFileSync(join(siteDir, 'index.html'), '<!doctype html><html><body>serve-root-ok</body></html>\n')
      writeFileSync(join(siteDir, 'widget', 'index.html'), '<!doctype html><html><body>serve-widget-ok</body></html>\n')
      writeFileSync(join(siteDir, 'big.js'), BIG_JS_BODY)
      // why: The config sits at the SITE root (not the cwd) to pin artifact-carried discovery: `--root` alone must find and apply it.
      writeFileSync(
        join(siteDir, 'hf-serve.config.json'),
        `${JSON.stringify(
          {
            embedders: ["'self'", 'https://host.example'],
            permissionsPolicy: { camera: [], geolocation: ['self'] },
            headers: [{ headers: { 'X-Frame-Test': 'e2e' } }],
          },
          null,
          2
        )}\n`
      )
      // why: Spawning from the site's parent directory pins that `--root` plus the artifact-carried config works without any cwd-based config discovery.
      const started = await startOnFreePorts(
        1,
        ([port]) =>
          spawn('node', [hfBin, 'serve', '--root', siteDir, '--port', String(port)], {
            cwd: scratch.path,
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
          }),
        (collected) => collected.includes('→ http://'),
        30000
      )
      child = started.child
      servePort = started.ports[0] as number
      cliOutput = started.output
      const match = cliOutput().match(/→ (\S+)/)
      const serveUrl = match ? match[1] : ''
      firstResponse = await waitForUrl(serveUrl, 10000)

      rootHeaders = (await fetchRawUrl(serveUrl)).headers
      widgetResponse = await fetchUrl(`${serveUrl}widget/`)
      const unslashed = await fetchRawUrl(`${serveUrl}widget`)
      unslashedWidget = { status: unslashed.status, location: unslashed.headers['location'] as string | undefined }
      const bigJs = await fetchRawUrl(`${serveUrl}big.js`, { 'accept-encoding': 'gzip' })
      bigJsResponse = { status: bigJs.status, encoding: bigJs.headers['content-encoding'] as string | undefined, body: bigJs.body }
      configResponse = await fetchUrl(`${serveUrl}hf-serve.config.json`)

      // why: The regression being pinned is the serve command exiting right after startup; the server must still answer past the three-second mark.
      await delay(3200)
      const probe = await fetchUrl(serveUrl)
      aliveAfterThreeSeconds = { running: child.exitCode === null, status: probe.status }

      exit = await sendSignal(child, 'SIGINT')
    },
    { timeout: SERVE_SUITE_TIMEOUT }
  )

  afterAll(() => {
    if (child !== undefined && child.exitCode === null) {
      child.kill('SIGKILL')
    }
    scratch.remove()
  })

  it('prints the serving line with the root and its URL', () => {
    expect(cliOutput()).toContain(`${siteDir} → http://localhost:${servePort}/`)
  })

  it('serves the root index over HTTP', () => {
    expect(firstResponse).toEqual(expect.objectContaining({ status: 200, body: expect.stringContaining('serve-root-ok') }))
  })

  it('serves the sub-app from its directory URL', () => {
    expect(widgetResponse).toEqual(expect.objectContaining({ status: 200, body: expect.stringContaining('serve-widget-ok') }))
  })

  it('redirects the unslashed sub-app path to its directory URL', () => {
    expect(unslashedWidget).toEqual({ status: 301, location: '/widget/' })
  })

  it('applies the artifact-carried header rule to the root response', () => {
    expect(rootHeaders).toEqual(expect.objectContaining({ 'x-frame-test': 'e2e' }))
  })

  it('sends the frame-ancestors policy the carried embedders declare', () => {
    expect(rootHeaders).toEqual(expect.objectContaining({ 'content-security-policy': "frame-ancestors 'self' https://host.example" }))
  })

  it('sends the permissions policy the carried config declares', () => {
    expect(rootHeaders).toEqual(expect.objectContaining({ 'permissions-policy': 'camera=(), geolocation=(self)' }))
  })

  it('gzip-compresses the large script for a client that accepts gzip', () => {
    // note: Encoding and payload are two facets of the same compressed response, so one assertion pins both.
    const payload = gunzipSync(bigJsResponse?.body as Buffer).toString('utf8')
    expect({ status: bigJsResponse?.status, encoding: bigJsResponse?.encoding, payload }).toEqual({
      status: 200,
      encoding: 'gzip',
      payload: BIG_JS_BODY,
    })
  })

  it('denies the artifact-carried config file itself', () => {
    expect(configResponse).toEqual(expect.objectContaining({ status: 404 }))
  })

  it('emits an access-log line for each request', () => {
    // why: Two distinct request paths prove per-request logging rather than a single lucky line.
    const output = cliOutput()
    expect({ root: output.includes('GET / 200'), widget: output.includes('GET /widget/ 200') }).toEqual({ root: true, widget: true })
  })

  it('stays alive and keeps serving past three seconds', () => {
    expect(aliveAfterThreeSeconds).toEqual({ running: true, status: 200 })
  })

  it('exits cleanly on SIGINT', () => {
    expect(exit).toEqual(cleanSignalExit('SIGINT'))
  })
})
