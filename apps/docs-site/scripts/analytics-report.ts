#!/usr/bin/env node
/**
 * The operator's analytics report: reads the site's GA4 property through the
 * Google Analytics Data API, read-only, and prints traffic, product interest,
 * meaningful actions and referrals for a range of days.
 *
 *   npx tsx scripts/analytics-report.ts --since 7d
 *   npx tsx scripts/analytics-report.ts --from 2026-12-01 --to 2026-12-31 --top 20 --json
 *
 * Credentials come from the environment only and never from a file inside the
 * repository; the key, the token and Google's raw responses are never printed.
 * `--help` lists the options and variables.
 */
import type { Fetch, FetchInit, FetchResponse } from '../src/lib/analytics-report/google-auth'
import type { RunReport } from '../src/lib/analytics-report/report'
import { readFileSync, statSync } from 'node:fs'
import { relative, resolve, isAbsolute } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { formatAnalyticsReport, printable } from '../src/lib/analytics-report/format'
import { readServiceAccountKey, serviceAccountToken } from '../src/lib/analytics-report/google-auth'
import { parseReportOptions, REPORT_USAGE } from '../src/lib/analytics-report/options'
import { buildAnalyticsReport } from '../src/lib/analytics-report/report'

/** The repository root: no credentials file may live under it, tracked or not. */
const WORKSPACE_ROOT = resolve(__dirname, '../../..')

/** How long one request to Google may take, in milliseconds. */
const REQUEST_TIMEOUT_MS = 30_000

/**
 * Ends the run with a message on standard error.
 *
 * @param message - What went wrong, naming no secret.
 */
function fail(message: string): never {
  process.stderr.write(`analytics-report: ${message}\n`)
  process.exit(1)
}

/**
 * Sends one request to Google, giving up after {@link REQUEST_TIMEOUT_MS}.
 *
 * @param url - A Google endpoint: the token endpoint or the property's `runReport`.
 * @param init - The POST to send.
 * @returns Google's response.
 */
function boundedFetch(url: string, init: FetchInit): Promise<FetchResponse> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
}

/** The error shape the Data API answers with: `{ error: { message } }`. */
interface GoogleErrorBody {
  /** The error, when the body carries one. */
  error?: GoogleError
}

/** One Data API error. */
interface GoogleError {
  /** Google's explanation, untrusted until made printable. */
  message?: unknown
}

/**
 * Finds an access token: the one given, or one traded for a service account's key.
 *
 * @returns A bearer token for the `analytics.readonly` scope, never printed.
 */
async function accessToken(): Promise<string> {
  const given = process.env['HF_GA_ACCESS_TOKEN']
  if (given !== undefined && given !== '') {
    return given
  }
  const path = process.env['HF_GA_CREDENTIALS']
  if (path === undefined || path === '') {
    fail('set HF_GA_CREDENTIALS to a service-account key file, or HF_GA_ACCESS_TOKEN to a token (see --help)')
  }
  const absolute = resolve(path)
  const inside = relative(WORKSPACE_ROOT, absolute)
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) {
    fail('the credentials file is inside the repository; keep it outside the checkout so it can never be committed')
  }
  let text: string
  try {
    // why: a key others on the machine can read is a key others hold, so the operator is told; the report still runs. Windows reports no permission bits, so the check is POSIX-only
    if (process.platform !== 'win32' && (statSync(absolute).mode & 0o077) !== 0) {
      process.stderr.write('analytics-report: warning: the credentials file is readable by other users; chmod 600 it\n')
    }
    text = readFileSync(absolute, 'utf8')
  } catch {
    fail('the credentials file cannot be read')
  }
  const key = readServiceAccountKey(text)
  if (!key.ok) {
    fail(key.problem)
  }
  const fetchWithLimit: Fetch = boundedFetch
  const token = await serviceAccountToken(key.key, fetchWithLimit, floor(dateNow() / 1000))
  if (!token.ok) {
    fail(printable(token.problem, 200))
  }
  return token.token
}

/**
 * Runs the report.
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${REPORT_USAGE}\n`)
    return
  }
  const parsed = parseReportOptions(argv)
  if (!parsed.ok) {
    fail(`${parsed.problem}\n\n${REPORT_USAGE}`)
  }
  const propertyId = process.env['HF_GA_PROPERTY_ID'] ?? ''
  if (!/^\d{1,20}$/.test(propertyId)) {
    fail('set HF_GA_PROPERTY_ID to the numeric GA4 property id (Admin → Property details), not the G-… measurement id')
  }
  const token = await accessToken()
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`
  const runReport: RunReport = async (request) => {
    const response = await boundedFetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: stringify(request),
    })
    let body: unknown = null
    try {
      body = parse(await response.text())
    } catch {
      // why: a body that is not JSON is reported by its status alone
    }
    if (response.ok) {
      return { ok: true, body }
    }
    const error = (body as GoogleErrorBody | null)?.error?.message
    return { ok: false, status: response.status, message: printable(typeof error === 'string' ? error : 'no message', 200) }
  }
  const report = await buildAnalyticsReport(propertyId, parsed.options, runReport)
  process.stdout.write(`${parsed.options.json ? stringify(report, null, 2) : formatAnalyticsReport(report)}\n`)
}

main().catch((error: unknown) => {
  const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
  fail(
    timedOut
      ? 'Google took too long to answer'
      : `the report failed: ${printable(error instanceof Error ? error.message : 'unknown error', 200)}`
  )
})
