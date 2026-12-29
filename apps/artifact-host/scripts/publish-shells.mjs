#!/usr/bin/env node
/**
 * Publish the demo shells the docs site vendors to the artifact host, each under a workload token of its own, and read each back.
 *
 * The main run's `artifact-host` job runs this. A shell is one tarball of `apps/docs-site/vendor`, named
 * `hyperfrontend-demo-<x>-shell-<version>.tgz`; it is sent as the host's release `demo-<x>-shell` at that version. The host
 * answers 201 the first time and 200 for the same release again, so a run that publishes nothing new still passes. After either,
 * the tarball is read back as anyone reads it and compared byte for byte with the one sent: a release keeps the first tarball it
 * was uploaded with, and a lockfile pins those bytes.
 *
 * A token publishes one release, so one is asked of the CI host for every upload. An upload cut by a reset, or answered 502, 503
 * or 504, is sent again under a new token, since a publish is safe to repeat; any other answer is final.
 *
 * Written as plain JavaScript with no dependencies, so the job needs Node.js and the checkout alone.
 *
 * Environment:
 *
 *   ACTIONS_ID_TOKEN_REQUEST_URL    where the job asks its workload token, set by the CI host for a job that may ask (required)
 *   ACTIONS_ID_TOKEN_REQUEST_TOKEN  the bearer of that request (required)
 *   HF_ARTIFACT_HOST                the host's origin (default https://artifacts.hyperfrontend.dev)
 *   HF_ARTIFACT_HOST_AUDIENCE       the audience the token is asked for (default hyperfrontend-artifact-host)
 *   HF_ARTIFACT_HOST_RETRY_MS       how long to wait before an upload is sent again where the answer names no wait (default 5000)
 *
 * Usage, from the workspace root:
 *
 *   node apps/artifact-host/scripts/publish-shells.mjs [directory]
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The directory of the docs site's vendored tarballs, which is published when no other is named. */
const VENDOR_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs-site', 'vendor')

/** The tenant every shell is published under. */
const TENANT = 'hyperfrontend'

/** A vendored shell's tarball: the host's name for it and its version. */
const VENDORED = /^hyperfrontend-(demo-[a-z0-9-]+-shell)-([0-9]+\.[0-9]+\.[0-9]+)\.tgz$/

/** How many times one upload is sent at most. */
const ATTEMPTS = 5

/** The longest wait before an upload is sent again, whatever the answer asks for. */
const LONGEST_RETRY_MS = 60 * 1000

/** How long each request may take: the token, the upload within the host's own two minutes and its answer, and the read. */
const TOKEN_MS = 30 * 1000
const PUBLISH_MS = 180 * 1000
const READ_MS = 60 * 1000

/** The answers after which an upload is sent again: the platform's edge found the host restarting, the host was busy, or it did not answer in time. */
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
 * Publishes one tarball, sending it again under a new token after a reset of the connection or an answer that says to.
 *
 * @param {{ origin: string, audience: string, retryMs: number }} host - The host and how it is asked.
 * @param {{ name: string, version: string, bytes: Buffer }} shell - The shell.
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>} The last answer, with status 0 where none came.
 */
async function publish(host, shell) {
  for (let attempt = 1; ; attempt++) {
    const token = await workloadToken(host.audience)
    const response = await fetch(`${host.origin}/v1/${TENANT}/releases/${shell.name}/${shell.version}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/gzip' },
      body: shell.bytes,
      signal: AbortSignal.timeout(PUBLISH_MS),
    }).catch(() => null)
    if ((response !== null && !AGAIN.includes(response.status)) || attempt === ATTEMPTS) {
      return { status: response?.status ?? 0, body: (await response?.json().catch(() => null)) ?? {} }
    }
    const wait = retryWait(response, host.retryMs)
    await response?.arrayBuffer().catch(() => null)
    process.stdout.write(
      `shell ${shell.name}@${shell.version}: ${response === null ? 'no answer' : `answered ${response.status}`}, sent again in ${wait} ms\n`
    )
    await pause(wait)
  }
}

/**
 * Publishes one shell and reads its tarball back.
 *
 * @param {{ origin: string, audience: string, retryMs: number }} host - The host and how it is asked.
 * @param {{ name: string, version: string, bytes: Buffer }} shell - The shell.
 * @returns {Promise<string>} The line that says what the host holds.
 * @throws {PublishError} When the host refuses the shell, or serves other bytes than were sent.
 */
async function settle(host, shell) {
  const label = `shell ${shell.name}@${shell.version}`
  const published = await publish(host, shell)
  if (published.status !== 200 && published.status !== 201) {
    const code = typeof published.body.code === 'string' ? ` ${published.body.code}` : ''
    throw new PublishError(`${label}: ${published.status === 0 ? 'the host did not answer' : `refused with ${published.status}${code}`}`)
  }
  const served = await fetch(`${host.origin}/v1/${TENANT}/releases/${shell.name}/${shell.version}/tarball`, {
    signal: AbortSignal.timeout(READ_MS),
  }).catch(() => null)
  if (served === null || served.status !== 200) {
    throw new PublishError(`${label}: its tarball was not read back${served === null ? '' : ` (status ${served.status})`}`)
  }
  const bytes = Buffer.from(await served.arrayBuffer())
  if (!bytes.equals(shell.bytes)) {
    throw new PublishError(`${label}: the host serves a tarball of sha256 ${sha256(bytes)}, and the one sent is ${sha256(shell.bytes)}`)
  }
  return `${label}: ${published.status === 201 ? 'published' : 'held'}, release ${published.body.release}, tarball sha256 ${sha256(bytes)}`
}

const directory = process.argv[2] === undefined ? VENDOR_DIR : resolve(process.argv[2])
const host = {
  origin: process.env.HF_ARTIFACT_HOST || 'https://artifacts.hyperfrontend.dev',
  audience: process.env.HF_ARTIFACT_HOST_AUDIENCE || 'hyperfrontend-artifact-host',
  retryMs: Number(process.env.HF_ARTIFACT_HOST_RETRY_MS || '5000'),
}
const shells = readdirSync(directory)
  .sort()
  .flatMap((file) => {
    const match = VENDORED.exec(file)
    return match === null ? [] : [{ name: match[1], version: match[2], bytes: readFileSync(join(directory, file)) }]
  })
let failed = shells.length === 0
if (failed) {
  process.stderr.write(`no shell tarball in ${directory}\n`)
}
// why: one at a time, since the host holds one publish at a time and answers a second 503 busy
for (const shell of shells) {
  try {
    process.stdout.write(`${await settle(host, shell)}\n`)
  } catch (error) {
    failed = true
    process.stderr.write(`${error instanceof PublishError ? error.message : `shell ${shell.name}@${shell.version}: ${error}`}\n`)
  }
}
process.exit(failed ? 1 : 0)
