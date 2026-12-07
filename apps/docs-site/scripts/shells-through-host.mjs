#!/usr/bin/env node
/**
 * Round-trips every vendored demo shell through a local artifact host and checks the installed copies against the manifests it serves.
 *
 * The host is the CI build of `service-artifact-host`, sealed with one service key whose secret is fresh for this run. Each shell tarball is
 * published to it, selected by its version, read back as a tarball and a manifest, and every file the manifest lists is hashed in the copy
 * npm installed under `node_modules`. Nothing in the tree is written: the host's data lives in a temporary directory removed at the end.
 */
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VENDOR_DIR = join(SITE_ROOT, 'vendor')
const HOST_MAIN = resolve(SITE_ROOT, '..', '..', 'dist', 'apps', 'artifact-host-ci', 'main.cjs')
const TENANT = 'hyperfrontend'

// note: A vendored shell's tarball: the host's name for it and its version.
const VENDORED = /^hyperfrontend-(demo-[a-z0-9-]+-shell)-([0-9]+\.[0-9]+\.[0-9]+)\.tgz$/

// note: The runner's start timeout, and the stop the service is given before the round trip fails.
const START_MS = 30000
const STOP_MS = 20000

// note: How often an upload cut by a reset or answered 503 busy is sent again, and how long apart.
const ATTEMPTS = 3
const RETRY_MS = 1000

/** A difference between what the host served and what the site holds, named by its shell and its member. */
class Mismatch extends Error {}

/**
 * Hashes bytes with SHA-256.
 *
 * @param {Uint8Array} bytes - The bytes.
 * @returns {string} The digest in hexadecimal.
 */
function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Waits.
 *
 * @param {number} ms - How long.
 * @returns {Promise<void>} Resolves after the wait.
 */
function pause(ms) {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

/**
 * Starts the host's CI build on a free port of the loopback interface and waits for its started line.
 *
 * @param {string} data - The data directory.
 * @param {string} key - The secret of its one key.
 * @returns {Promise<{ child: import('node:child_process').ChildProcess, origin: string }>} The process and the address it answers on.
 */
function startHost(data, key) {
  // why: the build is started as a platform starts it, node on main.cjs with no shell, and given only what it reads
  const child = spawn(process.execPath, [HOST_MAIN], {
    env: { PATH: process.env.PATH ?? '', ARTIFACT_HOST_DATA_DIR: data, PORT: '0', HOST: '127.0.0.1', ARTIFACT_HOST_KEY_LOCAL: key },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stderr.setEncoding('utf8').on('data', (chunk) => (output += chunk))
  return new Promise((resolveStart, rejectStart) => {
    const timer = setTimeout(() => rejectStart(new Error(`the host did not start within ${START_MS} ms:\n${output}`)), START_MS)
    const early = (code) => {
      clearTimeout(timer)
      rejectStart(new Error(`the host exited with code ${code} before it started:\n${output}`))
    }
    child.once('exit', early)
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk
      const started = /^started port=([0-9]+)/m.exec(output)
      if (started !== null) {
        clearTimeout(timer)
        child.off('exit', early)
        resolveStart({ child, origin: `http://127.0.0.1:${started[1]}` })
      }
    })
  })
}

/**
 * Stops the host with SIGTERM and waits for it to exit.
 *
 * @param {import('node:child_process').ChildProcess} child - The host.
 * @returns {Promise<number | null>} Its exit code, or null when it was killed after the stop ran out.
 */
function stopHost(child) {
  return new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolveStop(null)
    }, STOP_MS)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolveStop(code)
    })
    child.kill('SIGTERM')
  })
}

/**
 * Publishes a tarball, sending it again after a reset of the connection or a 503 busy, since a publish is safe to repeat.
 *
 * @param {string} origin - The host's address.
 * @param {string} key - The secret of its key.
 * @param {string} name - The shell's name.
 * @param {string} version - Its version.
 * @param {Buffer} tarball - The tarball.
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>} The last answer.
 */
async function publish(origin, key, name, version, tarball) {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(`${origin}/v1/${TENANT}/releases/${name}/${version}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/gzip', 'X-Api-Key': key },
      body: tarball,
    }).then(
      async (response) => ({ status: response.status, body: await response.json() }),
      () => null
    )
    if ((answer !== null && answer.status !== 503) || attempt === ATTEMPTS) {
      return answer ?? { status: 0, body: {} }
    }
    await pause(RETRY_MS)
  }
}

/**
 * Fails the round trip of one shell unless a check holds.
 *
 * @param {boolean} holds - Whether the check holds.
 * @param {string} name - The shell.
 * @param {string} member - What differs.
 */
function check(holds, name, member) {
  if (!holds) {
    throw new Mismatch(`shell ${name}: ${member} differs`)
  }
}

/**
 * Round-trips one shell: publishes it, selects it, reads its tarball and manifest back, and checks the installed copy against the manifest.
 *
 * @param {string} origin - The host's address.
 * @param {string} key - The secret of its key.
 * @param {string} file - The tarball's file name in the vendor directory.
 * @returns {Promise<string>} The line that says the shell matches.
 */
async function roundTrip(origin, key, file) {
  const [, name, version] = VENDORED.exec(file)
  const tarball = readFileSync(join(VENDOR_DIR, file))
  const published = await publish(origin, key, name, version, tarball)
  check(published.status === 201, name, `publish (status ${published.status})`)
  const release = published.body.release
  const selected = await (await fetch(`${origin}/v1/${TENANT}/select/${name}?range=${encodeURIComponent(version)}`)).json()
  check(selected.version === version && selected.release === release, name, 'selection')
  const served = Buffer.from(await (await fetch(`${origin}/v1/${TENANT}/releases/${name}/${version}/tarball`)).arrayBuffer())
  check(served.equals(tarball), name, 'tarball')
  const manifestBytes = Buffer.from(await (await fetch(`${origin}/v1/${TENANT}/releases/${name}/${version}/manifest`)).arrayBuffer())
  check(sha256(manifestBytes) === release, name, 'manifest')
  const installed = join(SITE_ROOT, 'node_modules', '@hyperfrontend', name)
  for (const listed of JSON.parse(manifestBytes.toString('utf8')).files) {
    const bytes = readFileSync(join(installed, listed.path))
    check(bytes.length === listed.size && sha256(bytes) === listed.sha256, name, listed.path)
  }
  check(readFileSync(join(installed, 'hf-release.json')).equals(manifestBytes), name, 'hf-release.json')
  return `shell ${name}@${version} release ${release}: installed copy matches`
}

const files = readdirSync(VENDOR_DIR)
  .filter((file) => VENDORED.test(file))
  .sort()
const data = mkdtempSync(join(tmpdir(), 'shells-through-host-'))
const key = randomBytes(32).toString('base64url')
let host
let failure = null
try {
  host = await startHost(data, key)
  for (const file of files) {
    process.stdout.write(`${await roundTrip(host.origin, key, file)}\n`)
  }
} catch (error) {
  failure = error
} finally {
  const code = host === undefined ? 0 : await stopHost(host.child)
  rmSync(data, { recursive: true, force: true })
  if (failure === null && code !== 0) {
    failure = new Error(`the host exited with code ${code} after SIGTERM`)
  }
}
if (failure !== null) {
  process.stderr.write(`${failure.message}\n`)
  process.exit(1)
}
