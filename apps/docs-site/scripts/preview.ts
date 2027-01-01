#!/usr/bin/env node
/**
 * Serves the docs site for review with everything a local site cannot otherwise reach, and lists and stops the reviews running.
 *
 * The site reads the run state and the statistics service in the browser, and both answer only the origins the deployed site is served
 * from; the deployed demos, likewise, let only the deployed site frame them. So a plain local server draws those pages empty. A review
 * stands one port in front of the site that also relays the services, which makes every read same-origin, and with `--demos` it
 * relays each deployed demo on a port of its own, which the site is pointed at. `--built` reviews a static export built for the
 * review, served as the deployed site's static host serves it, in place of the dev server.
 *
 * Every relay listens on the loopback interface only, reaches only an origin the repository declares or a service on this machine the
 * reviewer names, and sends a deployed origin nothing but reads. A review build carries no measurement.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ServiceDeclaration } from '../src/lib/site-preview/review-plan'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, posix, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isInteger, parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { logger } from '@hyperfrontend/logging'
import { edgeHeaders } from '../src/lib/edge-headers'
import { retargetOrigin } from '../src/lib/site-preview/export-files'
import { endBuildTurn, recordReview, releaseReview, reviewName, runningReviews, takeBuildTurn } from '../src/lib/site-preview/registry'
import { planReview, reviewOrigin } from '../src/lib/site-preview/review-plan'
import { exportHandler, LOOPBACK, listen, relay, toSite, upgradeToSite } from './preview-servers'

logger.setLogLevel('log')

const SITE_ROOT = resolve(__dirname, '..')

/** Where reviews keep their exports and their records: the workspace's ignored scratch directory. */
const REVIEW_ROOT = resolve(SITE_ROOT, '../../tmp/docs-preview')

/** Where each running review records itself. */
const RECORDS = join(REVIEW_ROOT, 'running')

/** The file whose holder is the one review building, since `next build` gives up at once when another holds `.next/`. */
const BUILD_TURN = join(REVIEW_ROOT, 'build.lock')

/** The services the site reads in the browser: the name a reviewer points one elsewhere by, its relay path and its variable. */
const SERVICE_ROUTES = [
  { name: 'runs', prefix: '/__runs', variable: 'NEXT_PUBLIC_RUN_STATE_ORIGIN' },
  { name: 'stats', prefix: '/__stats', variable: 'NEXT_PUBLIC_STATISTICS_ORIGIN' },
  { name: 'feedback', prefix: '/__feedback', variable: 'NEXT_PUBLIC_FEEDBACK_ORIGIN' },
] as const

/** What a build reads that the docs generation writes, each with the command that writes it, since a review build never regenerates. */
const GENERATED_INPUTS = [
  { path: '.generated', command: 'npm run generate' },
  { path: 'public/search-index.json', command: 'npm run generate' },
  { path: 'public/llms.txt', command: 'npm run generate' },
  { path: 'public/media', command: 'npm run copy-media' },
  { path: 'public/cards', command: 'npm run generate-article-cards' },
]

/** The deployed origins as the site declares them. */
interface DeclaredOrigins {
  /** The deployed site's origin, which the docs generation writes into every machine-readable file */
  readonly site: string
  /** The services the site reads in the browser, each at its deployed origin */
  readonly services: ServiceDeclaration[]
}

/**
 * The deployed origins as the site declares them.
 *
 * The site's constants read their variables when it is loaded, so those are cleared first: what a relay reaches, and what a review
 * rewrites, is what the repository declares, never what the shell happens to hold.
 *
 * @returns The site's origin, and each service with its relay path, its variable and its deployed origin
 */
async function declaredOrigins(): Promise<DeclaredOrigins> {
  for (const variable of ['NEXT_PUBLIC_SITE_URL', ...SERVICE_ROUTES.map((route) => route.variable)]) delete process.env[variable]
  const { FEEDBACK_ORIGIN, RUN_STATE_ORIGIN, SITE_URL, STATISTICS_ORIGIN } = await import('../src/lib/site')
  const deployed: Record<string, string> = { runs: RUN_STATE_ORIGIN, stats: STATISTICS_ORIGIN, feedback: FEEDBACK_ORIGIN }
  return { site: SITE_URL, services: SERVICE_ROUTES.map((route) => ({ ...route, deployed: deployed[route.name] ?? '' })) }
}

/**
 * Run a command to its end, its output shown.
 *
 * @param args - The arguments to Node
 * @param env - The environment
 * @param children - Where the running child is kept, so a stop reaches it
 * @returns Once it exits cleanly
 * @throws {Error} When it fails
 */
function run(args: string[], env: NodeJS.ProcessEnv, children: Set<ReturnType<typeof spawn>>): Promise<void> {
  return createPromise((done, fail) => {
    const child = spawn(process.execPath, args, { cwd: SITE_ROOT, stdio: 'inherit', env })
    children.add(child)
    child.on('exit', (code, signal) => {
      children.delete(child)
      if (code === 0) done()
      else fail(createError(`next build ended with ${signal ?? `exit code ${code}`}.`))
    })
  })
}

/**
 * Build the static export a review serves, unless `--reuse` finds one built for the same review.
 *
 * Only `next build` runs: the docs generation writes shared outputs every build of the checkout reads, so a review consumes what it
 * last wrote. The export goes to the review's own directory, and the edge's header rules are written beside it as a deployment's are.
 * The machine-readable files that generation wrote name the deployed site, so the export's copies are pointed at the review.
 *
 * @param exportDir - The review's export directory
 * @param siteEnv - The variables the export is built with
 * @param deployedSite - The deployed site's origin
 * @param reuse - Whether an export built with the same variables is served as it is
 * @param children - Where the running build is kept, so a stop reaches it
 */
async function buildExport(
  exportDir: string,
  siteEnv: Readonly<Record<string, string>>,
  deployedSite: string,
  reuse: boolean,
  children: Set<ReturnType<typeof spawn>>
): Promise<void> {
  const stamp = join(exportDir, '..', 'build.json')
  if (reuse) {
    const built = existsSync(stamp) ? stringify(parse(readFileSync(stamp, 'utf8'))) : null
    if (built === stringify(siteEnv) && existsSync(join(exportDir, 'index.html'))) {
      logger.log(`♻️  Serving the export built before: ${exportDir}`)
      return
    }
    throw createError('No export of this review was built with these ports and demos; start it again without --reuse.')
  }
  const missing = GENERATED_INPUTS.filter((input) => !existsSync(join(SITE_ROOT, input.path)))
  if (missing.length > 0) {
    throw createError(`A build reads what is missing here: ${missing.map((input) => `${input.path} (${input.command})`).join(', ')}.`)
  }
  rmSync(stamp, { force: true })
  logger.log(`🏗️  Building the export at ${exportDir}`)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...siteEnv,
    HF_DOCS_REVIEW_EXPORT_DIR: relative(SITE_ROOT, exportDir).split(sep).join(posix.sep),
    NODE_OPTIONS: '--max-old-space-size=4096',
  }
  delete env['HF_DOCS_DEPLOYMENT']
  for (
    let holder = takeBuildTurn(BUILD_TURN, process.pid), told = false;
    holder !== null;
    holder = takeBuildTurn(BUILD_TURN, process.pid)
  ) {
    if (!told) logger.log(`⏳ Waiting for the review build of process ${holder} to finish`)
    told = true
    await createPromise<void>((done) => setTimeout(() => done(), 5000))
  }
  try {
    await run([createRequire(__filename).resolve('next/dist/bin/next'), 'build', '--webpack'], env, children)
  } finally {
    endBuildTurn(BUILD_TURN, process.pid)
  }
  const markdown = readdirSync(exportDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => `/${relative(exportDir, join(entry.parentPath, entry.name)).split(sep).join(posix.sep)}`)
  for (const file of [...markdown, '/llms.txt']) {
    const path = join(exportDir, file)
    writeFileSync(path, retargetOrigin(readFileSync(path, 'utf8'), deployedSite, siteEnv['NEXT_PUBLIC_SITE_URL'] ?? deployedSite))
  }
  writeFileSync(join(exportDir, '_headers'), edgeHeaders(markdown))
  writeFileSync(stamp, `${stringify(siteEnv, null, 2)}\n`)
}

/** What a review is started with, from the command line. */
interface StartOptions {
  /** Whether a static export is built and served in place of the dev server */
  readonly built: boolean
  /** Whether the deployed demos are relayed */
  readonly demos: boolean
  /** Whether a built review serves the export it built before */
  readonly reuse: boolean
  /** The port a reviewer opens */
  readonly port: number
  /** The review's name, its port when none is given */
  readonly name?: string
  /** Services on this machine to relay in place of the deployed ones, as `name=origin` */
  readonly upstream: readonly string[]
  /** A `G-HFTEST` measurement ID a built review reports to, for checking consent in a browser */
  readonly analyticsTestId?: string
}

/**
 * Start a review and serve it until it is stopped.
 *
 * @param options - What the review is started with
 */
async function start(options: StartOptions): Promise<void> {
  const upstreams = fromEntries(
    options.upstream.map((pair) => {
      const cut = pair.indexOf('=')
      if (cut === -1) throw createError(`--upstream takes name=origin, not ${pair}.`)
      return [pair.slice(0, cut), pair.slice(cut + 1).replace(/\/$/, '')]
    })
  )
  const origins = await declaredOrigins()
  const plan = planReview({
    mode: options.built ? 'built' : 'dev',
    port: options.port,
    deployedDemos: options.demos,
    analyticsTestId: options.analyticsTestId,
    services: origins.services,
    upstreams,
  })
  const name = reviewName(options.name ?? String(plan.port))
  const exportDir = join(REVIEW_ROOT, name, 'out')
  const children = createSet<ReturnType<typeof spawn>>()
  recordReview(RECORDS, {
    name,
    pid: process.pid,
    // why: a review that measures, even into a test ID, is told apart from one that never does wherever reviews are listed
    mode: options.analyticsTestId === undefined ? plan.mode : `${plan.mode} test-measured ${options.analyticsTestId}`,
    ports: plan.ports,
    url: `${reviewOrigin(plan.port)}/`,
    ...(plan.mode === 'built' ? { exportDir } : {}),
    startedAt: createDate().toISOString(),
  })
  process.on('exit', () => {
    // why: a review ended by a crash would otherwise leave its dev server or build holding its ports, though none is listed
    for (const child of children) if (!child.killed) child.kill()
    endBuildTurn(BUILD_TURN, process.pid)
    releaseReview(RECORDS, name, process.pid)
  })
  // why: SIGHUP, the terminal closing, ends a process without its exit handler unless it is handled
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      for (const child of children) child.kill(signal)
      process.exit(0)
    })
  }

  let site: (asked: IncomingMessage, answer: ServerResponse) => void
  const front = createServer((asked, answer) => {
    const service = plan.services.find((candidate) => (asked.url ?? '').startsWith(`${candidate.prefix}/`))
    if (service === undefined) site(asked, answer)
    else void relay(service.upstream, service.writable, (asked.url ?? '').slice(service.prefix.length), asked, answer)
  })
  if (plan.mode === 'built') {
    await buildExport(exportDir, plan.siteEnv, origins.site, options.reuse, children)
    site = exportHandler(exportDir)
  } else {
    const sitePort = plan.port + 1
    site = toSite(sitePort)
    front.on('upgrade', upgradeToSite(sitePort))
    const dev = spawn(
      process.execPath,
      [createRequire(__filename).resolve('next/dist/bin/next'), 'dev', '--webpack', '-H', LOOPBACK, '-p', `${sitePort}`],
      {
        cwd: SITE_ROOT,
        stdio: 'inherit',
        env: { ...process.env, ...plan.siteEnv },
      }
    )
    children.add(dev)
    dev.on('exit', (code) => process.exit(code ?? 1))
  }
  await listen(front, plan.port, 'the site')
  for (const demo of plan.demos) {
    await listen(
      createServer((asked, answer) => void relay(demo.upstream, false, asked.url ?? '/', asked, answer)),
      demo.port,
      `the ${demo.slug} demo`
    )
  }
  for (const service of plan.services.filter((candidate) => candidate.writable))
    logger.log(`🔁 ${service.prefix} relays ${service.upstream}`)
  logger.log(`\nReview ${name} at ${reviewOrigin(plan.port)}/  ·  stop it with: npm run preview -- stop ${name}\n`)
}

/** List the reviews running. */
function list(): void {
  const running = runningReviews(RECORDS)
  if (running.length === 0) logger.log('No review is running.')
  for (const review of running) {
    logger.log(
      `${review.name}  ${review.mode}  ${review.url}  ports ${review.ports.join(', ')}  process ${review.pid}  since ${review.startedAt}`
    )
  }
}

/**
 * Stop one review by its name, signalling the process it recorded and nothing else.
 *
 * @param name - The review's name
 * @throws {Error} When no name is given or no review of that name runs
 */
function stop(name: string | undefined): void {
  if (name === undefined) throw createError('Name the review to stop: npm run preview -- stop <name>. npm run preview -- list names them.')
  const review = runningReviews(RECORDS).find((candidate) => candidate.name === reviewName(name))
  if (review === undefined) throw createError(`No review named ${name} is running.`)
  process.kill(review.pid, 'SIGTERM')
  logger.log(`Stopped ${review.name} (process ${review.pid}).`)
}

/**
 * Read the command line and do what it asks: `start` (the default), `list` or `stop <name>`.
 *
 * @param argv - The arguments after the script
 * @returns Once the command is done; a review's start returns once it serves, and it serves until stopped
 */
async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      built: { type: 'boolean', default: false },
      demos: { type: 'boolean', default: false },
      reuse: { type: 'boolean', default: false },
      port: { type: 'string' },
      name: { type: 'string' },
      upstream: { type: 'string', multiple: true, default: [] },
      'analytics-test-id': { type: 'string' },
    },
  })
  const [command = 'start', target] = positionals
  if (command === 'list') return list()
  if (command === 'stop') return stop(target)
  if (command !== 'start') throw createError(`Unknown command ${command}: use start, list or stop <name>.`)
  const port = parseInt(values.port ?? process.env['PREVIEW_PORT'] ?? '3200', 10)
  if (!isInteger(port) || port < 1024 || port > 65000) throw createError(`--port takes a port from 1024 to 65000, not ${values.port}.`)
  await start({
    built: values.built,
    demos: values.demos,
    reuse: values.reuse,
    port,
    name: values.name,
    upstream: values.upstream,
    analyticsTestId: values['analytics-test-id'],
  })
}

main(process.argv.slice(2)).catch((error: unknown) => {
  logger.error(`\n❌ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
