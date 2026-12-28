#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { logger } from '@hyperfrontend/logging'
import { LAUNCH_FILM } from '../src/components/landing/discovery-model'
import { MARKDOWN_CONTENT_TYPE, STANDING_RULES } from '../src/lib/edge-headers'
import { SITE_URL } from '../src/lib/site'

logger.setLogLevel('log')

const WORKSPACE_ROOT = resolve(__dirname, '../../..')

/** What a path of a deployment must answer. */
interface PathCheck {
  /** The path asked for */
  readonly path: string
  /** The status it answers */
  readonly status: number
  /** The content type it answers, whole */
  readonly contentType?: string
  /** Headers it answers beyond those of every path, by name */
  readonly headers?: Readonly<Record<string, string>>
  /** Text its body holds */
  readonly body?: string
}

/**
 * The paths a deployment is asked for, each with what it must answer: a page
 * of each kind, a page's machine-readable counterpart, what crawlers and feed
 * readers fetch, and a path that does not exist.
 */
const PATHS: readonly PathCheck[] = [
  { path: '/', status: 200, contentType: 'text/html; charset=utf-8' },
  { path: '/docs/guides/build-a-json-api/', status: 200, contentType: 'text/html; charset=utf-8' },
  {
    path: '/docs/libraries/versioning/',
    status: 200,
    contentType: 'text/html; charset=utf-8',
    // why: a page names the site's one address as its own, whatever name it was fetched under
    body: `<link rel="canonical" href="${SITE_URL}/docs/libraries/versioning/"/>`,
  },
  { path: '/docs/libraries/versioning/git/', status: 200, contentType: 'text/html; charset=utf-8' },
  { path: '/docs/libraries/versioning/git.md', status: 200, contentType: MARKDOWN_CONTENT_TYPE },
  { path: '/llms.txt', status: 200, contentType: 'text/plain; charset=utf-8' },
  { path: '/robots.txt', status: 200, contentType: 'text/plain; charset=utf-8', body: `Sitemap: ${SITE_URL}/sitemap.xml` },
  { path: '/sitemap.xml', status: 200, contentType: 'application/xml', body: `<loc>${SITE_URL}/</loc>` },
  { path: '/feed.xml', status: 200, contentType: 'application/xml' },
  { path: '/search-index.json', status: 200, contentType: 'application/json' },
  { path: '/no-such-page/', status: 404, contentType: 'text/html; charset=utf-8' },
]

/** A browser and a window a deployment is looked at in. */
interface Target {
  /** The engine that draws the page */
  readonly engine: 'chromium'
  /** The window's size, as `<width>x<height>` */
  readonly viewport: string
}

/** The targets a deployment is looked at in, side by side: a desktop and a phone. */
const TARGETS: readonly Target[] = [
  { engine: 'chromium', viewport: '1440x900' },
  { engine: 'chromium', viewport: '390x844' },
]

/** The pages each target takes a picture of: the landing page, a guide, a package, the live download figures and the embedded demos. */
const PAGES: readonly string[] = ['/', '/docs/guides/build-a-json-api/', '/docs/libraries/versioning/', '/docs/downloads/', '/demos/']

/**
 * Ask a deployment for a path without following a redirect.
 *
 * @param url - The address
 * @param headers - Request headers
 * @returns The answer
 */
function ask(url: string, headers: Readonly<Record<string, string>> = {}): Promise<Response> {
  return fetch(url, { redirect: 'manual', headers })
}

/**
 * What an answer's headers lack.
 *
 * @param response - The answer
 * @param expected - The headers it must carry, by name
 * @returns One sentence for each header that is missing or different
 */
function headerProblems(response: Response, expected: Readonly<Record<string, string>>): string[] {
  return entries(expected)
    .filter(([name, value]) => response.headers.get(name) !== value)
    .map(([name, value]) => `${name} is ${response.headers.get(name) ?? 'absent'}, not ${value}`)
}

/**
 * Check one path of the list.
 *
 * @param origin - The deployment's origin
 * @param check - The path and what it must answer
 * @returns What is wrong with the answer, empty when nothing is
 */
async function checkPath(origin: string, check: PathCheck): Promise<string[]> {
  const response = await ask(`${origin}${check.path}`)
  const problems = headerProblems(response, { ...STANDING_RULES[0]?.headers, ...check.headers })
  if (response.status !== check.status) problems.push(`status is ${response.status}, not ${check.status}`)
  const contentType = response.headers.get('content-type')
  if (check.contentType !== undefined && contentType !== check.contentType)
    problems.push(`content-type is ${contentType ?? 'absent'}, not ${check.contentType}`)
  if (check.body !== undefined && !(await response.text()).includes(check.body)) problems.push(`the body lacks ${check.body}`)
  return problems
}

/**
 * Check that a file whose name carries its content hash is cached for good.
 *
 * @param origin - The deployment's origin
 * @returns The file asked for and what is wrong with its answer
 */
async function checkHashedFile(origin: string): Promise<[string, string[]]> {
  const [file] = /\/_next\/static\/[^"]+\.js/.exec(await (await ask(`${origin}/`)).text()) ?? []
  if (file === undefined) return ['/_next/static/', ['the landing page names no script under /_next/static/']]
  const response = await ask(`${origin}${file}`)
  const problems = headerProblems(response, { ...STANDING_RULES[1]?.headers })
  if (response.status !== 200) problems.push(`status is ${response.status}, not 200`)
  return [file, problems]
}

/**
 * Check that an address sends a request on to another, keeping its path and query.
 *
 * @param from - The address asked for
 * @param to - Where it must send the request
 * @returns What is wrong with the answer
 */
async function checkRedirect(from: string, to: string): Promise<string[]> {
  const response = await ask(from)
  const location = response.headers.get('location')
  if (response.status < 301 || response.status > 308) return [`status is ${response.status}, not a redirect`]
  return location === to ? [] : [`location is ${location ?? 'absent'}, not ${to}`]
}

/**
 * Check that the launch film is answered as a video another origin may embed, to a request for a range as a player makes it.
 *
 * @param origin - The deployment's origin
 * @returns What is wrong with the answer
 */
async function checkFilm(origin: string): Promise<string[]> {
  const response = await ask(`${origin}${LAUNCH_FILM.src}`, { Range: 'bytes=0-1' })
  // why: only the headers are read, and an edge that does not yet hold the file answers a range with all of it
  await response.body?.cancel()
  const problems = headerProblems(response, { 'content-type': 'video/mp4', ...STANDING_RULES[2]?.headers })
  if (response.status !== 206 && response.status !== 200) problems.push(`status is ${response.status}, not 206 or 200`)
  return problems
}

/**
 * Take a picture of one page in one target, with what the page wrote to its console beside it.
 *
 * @param origin - The deployment's origin
 * @param page - The page's path
 * @param target - The browser and window
 * @param directory - Where the picture goes
 * @returns The line the screenshot tool ends with, or why it failed
 */
function shoot(origin: string, page: string, target: Target, directory: string): Promise<string> {
  const name = page === '/' ? 'home' : page.split('/').filter(Boolean).join('-')
  const out = join(directory, `${name}-${target.engine}-${target.viewport}.png`)
  return createPromise<string>((done) => {
    let output = ''
    const child = spawn(
      process.execPath,
      [
        // why: the workspace's own command line, started the way the pipeline starts it, since `npx` cannot be spawned without a shell on Windows
        '--import',
        './libs/workspace/src/hooks/index.ts',
        'libs/workspace/bin/hf.mjs',
        'run',
        'tool-media:shot',
        `--url=${origin}${page}`,
        `--out=${out}`,
        `--viewport=${target.viewport}`,
        '--settle=3000',
        '--console',
      ],
      { cwd: WORKSPACE_ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.on('error', (error) => done(`${out}  failed: ${error.message}`))
    child.on('exit', (code) => {
      const lines = output.trim().split(/\r?\n/)
      done(code === 0 ? (lines.find((line) => line.includes('console errors')) ?? out) : `${out}  failed:\n${output.trim()}`)
    })
  })
}

/**
 * Report one check.
 *
 * @param subject - What was asked for
 * @param problems - What is wrong with its answer
 * @returns Whether nothing is
 */
function report(subject: string, problems: readonly string[]): boolean {
  if (problems.length === 0) logger.log(`✓ ${subject}`)
  else logger.error(`✗ ${subject}\n${problems.map((problem) => `    ${problem}`).join('\n')}`)
  return problems.length === 0
}

/**
 * Check a deployment of the site: ask it for every path of the list, for a
 * hashed file, over plain HTTP and, for a `www` name, at the bare domain; with
 * `--film`, for the launch film; with `--shots=<directory>`, take a picture of
 * each page in each target.
 *
 * The film is asked for only on request, since the first request an edge sees
 * for it after a deploy is what a person's first play would otherwise test.
 *
 * @param argv - The origin, then the options
 */
async function checkDeployment(argv: readonly string[]): Promise<void> {
  const given = argv.find((argument) => !argument.startsWith('--'))
  if (given === undefined) throw createError('Usage: npx tsx scripts/check-deployment.ts <origin> [--film] [--shots=<directory>]')
  const { origin, host } = createURL(given)
  // why: every answer is asked for at once and reported in the list's order, so two runs read alike
  const answers = (await promiseAll([
    ...PATHS.map(async (check) => [check.path, await checkPath(origin, check)]),
    checkHashedFile(origin),
    checkRedirect(`http://${host}/docs/?from=http`, `${origin}/docs/?from=http`).then((problems) => [`http://${host}`, problems]),
    ...(host.startsWith('www.')
      ? [
          checkRedirect(`https://${host.slice(4)}/docs/?from=apex`, `${origin}/docs/?from=apex`).then((problems) => [
            `https://${host.slice(4)}`,
            problems,
          ]),
        ]
      : []),
    ...(argv.includes('--film') ? [checkFilm(origin).then((problems) => [LAUNCH_FILM.src, problems])] : []),
  ])) as [string, string[]][]
  const results = answers.map(([subject, problems]) => report(subject, problems))
  const shots = argv.find((argument) => argument.startsWith('--shots='))?.slice('--shots='.length)
  if (shots !== undefined) {
    const directory = resolve(shots)
    mkdirSync(directory, { recursive: true })
    logger.log('')
    // why: the targets run side by side and each takes its pages in turn, so no two browsers of one target compete for a page
    const taken = (await promiseAll(
      TARGETS.map(async (target) => {
        const lines: string[] = []
        for (const page of PAGES) lines.push(await shoot(origin, page, target, directory))
        return lines
      })
    )) as string[][]
    for (const line of taken.flat()) logger.log(line)
  }
  if (results.includes(false)) process.exit(1)
}

checkDeployment(process.argv.slice(2)).catch((error: unknown) => {
  logger.error('\n❌ The deployment could not be checked:', error instanceof Error ? error.message : error)
  process.exit(1)
})
