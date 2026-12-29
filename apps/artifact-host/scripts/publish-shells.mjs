#!/usr/bin/env node
/**
 * Publish the demo shells a run packed to the artifact host, each one whose version the host does not hold, and read each back.
 *
 * The main run's `artifact-host` job runs this on the tarballs its `shells` job packed. A shell is one tarball named
 * `hyperfrontend-demo-<x>-shell-<version>.tgz`; it is the host's release `demo-<x>-shell` at that version. The release is first read as
 * anyone reads it. Held, it is left alone, since a release keeps the first tarball it was uploaded with: the line says whether the run
 * packed the same bytes or others, and others are released only by raising the version in the demo's `feature.config.ts`. Missing, the
 * tarball is uploaded and read back, and compared byte for byte with the one sent, since a lockfile pins those bytes. So a run that
 * releases nothing asks no token and still passes.
 *
 * A read the host answers neither 200 nor 404 decides nothing, and the upload is sent all the same: the host refuses a read for a spent
 * budget of bytes and never a publish, so a release is not held back by one. The upload's own answer then says what the host holds.
 *
 * A token publishes one release, so one is asked of the CI host for every upload. A request cut by a reset, or answered 502, 503 or
 * 504, is sent again, an upload under a new token, since a publish is safe to repeat; any other answer is final.
 *
 * What is read from the disk leaves the machine only checked, at both ends. A tarball is sent to the artifact host's own origin, or to
 * a loopback address where a suite stands a host in, and to no other origin, whatever the environment names. And it is sent only when
 * it is the shell its file name spells: a gzip archive within the host's bounds whose `package.json` names the package and the version
 * that pack to that file name, and which carries the release's manifest. Anything else in the directory is refused before a request is
 * made.
 *
 * Written as plain JavaScript with no dependencies, so the job needs Node.js and the tarballs alone, and runs nothing else while it may
 * ask for a token.
 *
 * Environment:
 *
 *   ACTIONS_ID_TOKEN_REQUEST_URL    where the job asks its workload token, set by the CI host for a job that may ask (required to upload)
 *   ACTIONS_ID_TOKEN_REQUEST_TOKEN  the bearer of that request (required to upload)
 *   HF_ARTIFACT_HOST                a loopback origin that stands in for the host; any other origin but the host's own is refused
 *   HF_ARTIFACT_HOST_AUDIENCE       the audience the token is asked for (default hyperfrontend-artifact-host)
 *   HF_ARTIFACT_HOST_RETRY_MS       how long to wait before a request is sent again where the answer names no wait (default 5000)
 *
 * Usage, from the workspace root:
 *
 *   node apps/artifact-host/scripts/publish-shells.mjs [directory]
 */
import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

/** Where the `pack-shells` target leaves the shells it packed, which is published when no other directory is named. */
const PACKED_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'dist', 'apps', 'artifact-host', 'shells')

/** The one origin a tarball and a token are sent to. */
const HOST_ORIGIN = 'https://artifacts.hyperfrontend.dev'

/** The host names of this machine, where a suite stands a host in. */
const LOOPBACK = ['127.0.0.1', '[::1]', 'localhost']

/** The host's own bounds on an upload: 16 MiB as it is sent, 64 MiB unpacked. */
const MAX_TARBALL_BYTES = 16 * 1024 * 1024
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024

/** The tenant every shell is published under. */
const TENANT = 'hyperfrontend'

/** A shell's tarball: the host's name for it and its version. */
const SHELL = /^hyperfrontend-(demo-[a-z0-9-]+-shell)-([0-9]+\.[0-9]+\.[0-9]+)\.tgz$/

/** How many times one request is sent at most. */
const ATTEMPTS = 5

/** The longest wait before a request is sent again, whatever the answer asks for. */
const LONGEST_RETRY_MS = 60 * 1000

/** How long each request may take: the token, the upload within the host's own two minutes and its answer, and the read. */
const TOKEN_MS = 30 * 1000
const PUBLISH_MS = 180 * 1000
const READ_MS = 60 * 1000

/** The answers after which a request is sent again: the platform's edge found the host restarting, the host was busy, or it did not answer in time. */
const AGAIN = [502, 503, 504]

/** A step that failed, with a message that names no secret. */
class PublishError extends Error {}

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
 * Reads where the shells are sent: the artifact host, or a loopback address in its place, and nowhere else.
 *
 * @param {string | undefined} named - What `HF_ARTIFACT_HOST` holds.
 * @returns {string} The origin.
 * @throws {PublishError} When the variable names any other origin, so that neither a tarball nor a token is sent to it.
 */
function destination(named) {
  if (named === undefined || named === '') {
    return HOST_ORIGIN
  }
  const url = URL.canParse(named) ? new URL(named) : null
  const local = url !== null && ['http:', 'https:'].includes(url.protocol) && LOOPBACK.includes(url.hostname)
  if (url === null || (url.origin !== HOST_ORIGIN && !local)) {
    throw new PublishError(`HF_ARTIFACT_HOST must be ${HOST_ORIGIN} or a loopback address: a tarball and a token are sent nowhere else`)
  }
  return url.origin
}

/**
 * Reads one file of an uncompressed tar by its whole path: each header's name and size, its body after it, up to the first zero block.
 * Enough for the ustar `npm pack` writes, whose two documents at the package's root have short paths.
 *
 * @param {Buffer} tar - The uncompressed tar.
 * @param {string} path - The file's path, as its header names it.
 * @returns {Buffer | null} The file's bytes, or null when the tar holds none of that path.
 */
function tarEntry(tar, path) {
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const size = Number.parseInt(tar.subarray(at + 124, at + 136).toString('ascii'), 8)
    if (!Number.isInteger(size)) {
      return null
    }
    if (
      tar
        .subarray(at, at + 100)
        .toString('utf8')
        .split('\0')[0] === path
    ) {
      return tar.subarray(at + 512, at + 512 + size)
    }
    at += 512 + Math.ceil(size / 512) * 512
  }
  return null
}

/**
 * Says what keeps a tarball from being the shell its file name spells.
 *
 * @param {string} file - The tarball's file name.
 * @param {Buffer} bytes - Its bytes.
 * @returns {string | null} The fault, or null for a shell packed under the name npm gives its package and version.
 */
function faultOf(file, bytes) {
  let tar
  try {
    tar = gunzipSync(bytes, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch {
    return 'it is not a gzip archive of at most 64 MiB unpacked'
  }
  let manifest = null
  try {
    manifest = JSON.parse(tarEntry(tar, 'package/package.json')?.toString('utf8') ?? '')
  } catch {
    manifest = null
  }
  if (typeof manifest?.name !== 'string' || typeof manifest?.version !== 'string') {
    return 'it holds no package.json with a name and a version'
  }
  const packed = `${manifest.name.replace(/^@/, '').replace('/', '-')}-${manifest.version}.tgz`
  if (packed !== file) {
    return `it holds ${manifest.name}@${manifest.version}, which packs as ${packed}`
  }
  return tarEntry(tar, 'package/hf-release.json') === null ? 'it carries no hf-release.json' : null
}

/**
 * Reads an open file up to the most the host takes, and no further however long the file is or grows.
 *
 * @param {number} descriptor - The open file.
 * @returns {Buffer | null} The file's bytes, or null for a file over the bound.
 */
function boundedBytes(descriptor) {
  const bytes = Buffer.allocUnsafe(MAX_TARBALL_BYTES + 1)
  let length = 0
  for (let read = -1; read !== 0 && length < bytes.length; length += read) {
    read = readSync(descriptor, bytes, length, bytes.length - length, null)
  }
  return length > MAX_TARBALL_BYTES ? null : bytes.subarray(0, length)
}

/**
 * Reads a shell's tarball, which must be the shell its file name spells before any of it is sent.
 *
 * @param {string} directory - The directory the tarball is in.
 * @param {{ file: string, name: string, version: string }} shell - The shell, as its file name spells it.
 * @returns {Buffer} The tarball's bytes.
 * @throws {PublishError} When the file is over the host's bound, or is not that shell.
 */
function tarballOf(directory, shell) {
  // why: the file is opened once and bounded as it is read, so the bytes that are checked and sent are the bytes that were measured
  const descriptor = openSync(join(directory, shell.file), 'r')
  let bytes
  try {
    bytes = boundedBytes(descriptor)
  } finally {
    closeSync(descriptor)
  }
  const fault = bytes === null ? 'it is over 16 MiB, the most the host takes' : faultOf(shell.file, bytes)
  if (bytes === null || fault !== null) {
    throw new PublishError(`shell ${shell.name}@${shell.version}: not sent: ${fault}`)
  }
  return bytes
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
 * Reads a variable that must be set.
 *
 * @param {string} name - The variable.
 * @returns {string} Its value.
 * @throws {PublishError} When it is unset or empty.
 */
function required(name) {
  const value = process.env[name] ?? ''
  if (value === '') {
    throw new PublishError(`${name} is not set: the job needs the permission id-token: write`)
  }
  return value
}

/**
 * Asks the CI host for a workload token of the job.
 *
 * @param {string} audience - The audience the host's settings name.
 * @returns {Promise<string>} The token.
 * @throws {PublishError} When the CI host does not grant one.
 */
async function workloadToken(audience) {
  const url = required('ACTIONS_ID_TOKEN_REQUEST_URL')
  const bearer = required('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
  // why: what a failed request says may quote what was sent, so only its status is passed on
  const response = await fetch(`${url}&audience=${encodeURIComponent(audience)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${bearer}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(TOKEN_MS),
  }).catch(() => null)
  if (response === null) {
    throw new PublishError('the CI host did not answer the token request')
  }
  const body = response.ok ? await response.json().catch(() => null) : null
  if (typeof body?.value !== 'string') {
    throw new PublishError(`the CI host answered the token request ${response.status} without a token`)
  }
  return body.value
}

/**
 * Reads how long an answer asks the next attempt to wait.
 *
 * @param {Response | null} response - The answer, or null where none came.
 * @param {number} fallback - The wait where the answer names none.
 * @returns {number} The wait in milliseconds, at most a minute.
 */
function retryWait(response, fallback) {
  const seconds = Number(response?.headers.get('retry-after') ?? '')
  return Number.isInteger(seconds) && seconds > 0 ? Math.min(seconds * 1000, LONGEST_RETRY_MS) : fallback
}

/**
 * Sends a request, and sends it again after a reset of the connection or an answer that says to.
 *
 * @param {{ retryMs: number }} host - How long to wait where the answer names no wait.
 * @param {string} label - What the request is for, as a line begins.
 * @param {() => Promise<Response | null>} send - Sends the request once; null where no answer came.
 * @returns {Promise<Response | null>} The last answer, its body unread, or null where none came.
 */
async function settled(host, label, send) {
  for (let attempt = 1; ; attempt++) {
    const response = await send()
    if ((response !== null && !AGAIN.includes(response.status)) || attempt === ATTEMPTS) {
      return response
    }
    const wait = retryWait(response, host.retryMs)
    await response?.arrayBuffer().catch(() => null)
    process.stdout.write(`${label}: ${response === null ? 'no answer' : `answered ${response.status}`}, sent again in ${wait} ms\n`)
    await pause(wait)
  }
}

/**
 * Reads a release's tarball as anyone reads it.
 *
 * @param {{ origin: string, retryMs: number }} host - The host.
 * @param {{ name: string, version: string }} shell - The shell.
 * @param {string} label - The shell, as a line begins.
 * @returns {Promise<{ status: number, bytes: Buffer }>} The last answer and its body, with status 0 where none came.
 */
async function read(host, shell, label) {
  const response = await settled(host, `${label}: read`, () =>
    fetch(`${host.origin}/v1/${TENANT}/releases/${shell.name}/${shell.version}/tarball`, { signal: AbortSignal.timeout(READ_MS) }).catch(
      () => null
    )
  )
  const body = await response?.arrayBuffer().catch(() => null)
  return { status: body == null ? 0 : response.status, bytes: Buffer.from(body ?? []) }
}

/**
 * Uploads one tarball, each time under a new token.
 *
 * @param {{ origin: string, audience: string, retryMs: number }} host - The host and how it is asked.
 * @param {{ name: string, version: string, bytes: Buffer }} shell - The shell.
 * @param {string} label - The shell, as a line begins.
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>} The last answer, with status 0 where none came.
 */
async function upload(host, shell, label) {
  const response = await settled(host, `${label}: upload`, async () => {
    const token = await workloadToken(host.audience)
    return fetch(`${host.origin}/v1/${TENANT}/releases/${shell.name}/${shell.version}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/gzip' },
      body: shell.bytes,
      signal: AbortSignal.timeout(PUBLISH_MS),
    }).catch(() => null)
  })
  return { status: response?.status ?? 0, body: (await response?.json().catch(() => null)) ?? {} }
}

/**
 * Says that the host holds a release this run did not make.
 *
 * @param {string} label - The shell, as a line begins.
 * @param {{ bytes: Buffer }} shell - The shell as this run packed it.
 * @param {boolean} same - Whether the host holds the bytes this run packed.
 * @returns {string} The line.
 */
function heldLine(label, shell, same) {
  return same
    ? `${label}: held, tarball sha256 ${sha256(shell.bytes)}`
    : `${label}: held, and this run packed another tarball (sha256 ${sha256(shell.bytes)}): a release keeps its first, so this one is released only under a raised version`
}

/**
 * Leaves a release the host holds as it is, and publishes one it lacks and reads it back.
 *
 * @param {{ origin: string, audience: string, retryMs: number }} host - The host and how it is asked.
 * @param {{ name: string, version: string, bytes: Buffer }} shell - The shell.
 * @returns {Promise<string>} The line that says what the host holds.
 * @throws {PublishError} When the host refuses the shell, or serves other bytes than were sent.
 */
async function settle(host, shell) {
  const label = `shell ${shell.name}@${shell.version}`
  const held = await read(host, shell, label)
  if (held.status === 200) {
    return heldLine(label, shell, held.bytes.equals(shell.bytes))
  }
  // why: only a 404 says the host lacks the release; a read refused for a spent budget says nothing, and a publish is never refused for one, so the upload is sent and its answer decides
  const published = await upload(host, shell, label)
  if (published.status === 200 || (published.status === 409 && published.body.code === 'release-differs')) {
    return heldLine(label, shell, published.status === 200)
  }
  if (published.status !== 201) {
    const code = typeof published.body.code === 'string' ? ` ${published.body.code}` : ''
    throw new PublishError(`${label}: ${published.status === 0 ? 'the host did not answer' : `refused with ${published.status}${code}`}`)
  }
  const served = await read(host, shell, label)
  if (served.status !== 200) {
    throw new PublishError(`${label}: its tarball was not read back${served.status === 0 ? '' : ` (status ${served.status})`}`)
  }
  if (!served.bytes.equals(shell.bytes)) {
    throw new PublishError(
      `${label}: the host serves a tarball of sha256 ${sha256(served.bytes)}, and the one sent is ${sha256(shell.bytes)}`
    )
  }
  return `${label}: published, release ${published.body.release}, tarball sha256 ${sha256(shell.bytes)}`
}

const directory = process.argv[2] === undefined ? PACKED_DIR : resolve(process.argv[2])
const shells = (existsSync(directory) ? readdirSync(directory) : []).sort().flatMap((file) => {
  const match = SHELL.exec(file)
  return match === null ? [] : [{ file, name: match[1], version: match[2] }]
})
let failed = shells.length === 0
if (failed) {
  process.stderr.write(`no shell tarball in ${directory}\n`)
}
let host = null
try {
  host = {
    origin: destination(process.env.HF_ARTIFACT_HOST),
    audience: process.env.HF_ARTIFACT_HOST_AUDIENCE || 'hyperfrontend-artifact-host',
    retryMs: Number(process.env.HF_ARTIFACT_HOST_RETRY_MS || '5000'),
  }
} catch (error) {
  failed = true
  process.stderr.write(`${error.message}\n`)
}
// why: one at a time, since the host holds one publish at a time and answers a second 503 busy; and none at all without a destination
for (const shell of host === null ? [] : shells) {
  try {
    process.stdout.write(`${await settle(host, { ...shell, bytes: tarballOf(directory, shell) })}\n`)
  } catch (error) {
    failed = true
    process.stderr.write(`${error instanceof PublishError ? error.message : `shell ${shell.name}@${shell.version}: ${error}`}\n`)
  }
}
process.exit(failed ? 1 : 0)
