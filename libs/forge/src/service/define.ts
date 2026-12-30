import type { ServiceDefinition, StartedService } from '@hyperfrontend/server'
import type { ForgeEnvironment, ForgeValues } from './environment'
import type { PrepareStep } from './prepare'
import type { ForgeOptions, ForgeRuntime, ForgeStores } from './runtime'
import { isAbsolute } from 'node:path'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { health, readiness, router, runService, startSchedule, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { optionalIdentity, registryToken, requireIdentity } from '@hyperfrontend/server/identity'
import { excludedClients } from '@hyperfrontend/server/shield'
import { backupHandlers } from './api/backups'
import { hookHandlers } from './api/hooks'
import { mirrorHandlers } from './api/mirrors'
import { profileHandlers } from './api/profiles'
import { registryHandlers } from './api/registry'
import { apiRoutes } from './api/routes'
import { openBackups } from './backup/open'
import { SYSTEM_CLOCK } from './clock'
import { prepareDataDirectory } from './data-dir'
import { createEgress } from './egress'
import { checkEnvironment, environmentShape } from './environment'
import { defaultKillTree } from './git/end'
import { createGitRunner } from './git/run'
import { createAddressTransfers, createPool } from './git/slots'
import { checkGitVersion } from './git/version'
import { webhookSchedule } from './hooks/worker'
import { bindInstance, countersCollection, LEASE_RENEW_MS, newsOnly, takeInstanceLease } from './instance'
import { createLimits } from './limits'
import { maintenanceSchedule } from './maintenance'
import { mirrorPullSchedule } from './mirror/pull'
import { mirrorPushSchedule } from './mirror/push'
import { openDefaultStores } from './open-stores'
import { refsRecorder } from './pushes/record'
import { createRegistry } from './registry/registry'
import { limitsOf, tenantOf, tokenPrefixOf } from './settings'
import { settingsProblems } from './settings-problems'
import { forgeTripwire, openForgeShield } from './shield'
import { createSignIn } from './sign-in'
import { transportRoutes } from './transport/routes'
import { conventionsOf, conventionsProblems } from './web/conventions'
import { preferRoute } from './web/prefs'
import { profileRoutes } from './web/profile'
import { createReadme } from './web/readme'
import { pageRoutes } from './web/routes'
import { marksProblems, staticParts } from './web/static'
import { themeProblems } from './web/theme'

// note: The members ForgeOptions has; any other is refused.
const OPTION_NAMES: readonly string[] = /*#__PURE__*/ freeze([
  'settings',
  'readmeWorker',
  'openStores',
  'backupStore',
  'shield',
  'shieldConnection',
  'theme',
  'marks',
  'conventions',
  'fetch',
  'git',
  'identity',
  'now',
  'platform',
  'killTree',
])

/**
 * Checks the options at definition: no member Forge does not name, a render worker's module given as a `URL` or an absolute path, and a
 * theme, marks and conventions that can be used as they are.
 *
 * @param options - The options as given.
 */
function checkOptions(options: ForgeOptions): void {
  const problems = [
    ...keys(options)
      .filter((name) => !OPTION_NAMES.includes(name))
      .map((name) => `"${name}" is not an option of defineForge.`),
    ...(!hasOwn(options, 'readmeWorker') ||
    options.readmeWorker instanceof URL ||
    (typeof options.readmeWorker === 'string' && isAbsolute(options.readmeWorker))
      ? []
      : ['"readmeWorker" must be a URL or an absolute path: pass new URL(import.meta.url), never import.meta.url.']),
    ...(options.theme === undefined ? [] : themeProblems(options.theme)),
    ...(options.marks === undefined ? [] : marksProblems(options.marks)),
    ...(options.conventions === undefined ? [] : conventionsProblems(options.conventions)),
  ]
  if (problems.length > 0) throw createTypeError(['Invalid Forge options:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
}

/**
 * Waits, or less when the signal aborts.
 *
 * @param ms - How long.
 * @param signal - What cuts it short.
 * @returns A promise that resolves when the wait is over.
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return createPromise((resolve) => {
    const timer = SYSTEM_CLOCK.setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        SYSTEM_CLOCK.clearTimeout(timer)
        resolve()
      },
      { once: true }
    )
  })
}

/** A schedule as the kernel starts it. */
type RunningSchedule = ReturnType<typeof startSchedule>

/**
 * Starts the schedules of outbound work, the ones through which an instance contacts another host: webhook deliveries, mirrors and
 * backups. With `FORGE_OUTBOUND` `off`, the setting of a drill or of a restored copy, none of them starts and none of the functions given
 * is called, so every job stays queued and nothing is contacted; `outbound-off` is reported once in their place.
 *
 * @param outbound - The value of `FORGE_OUTBOUND`.
 * @param report - The runner's report.
 * @param starters - One function per schedule, each starting its own; work that contacts another host adds its schedule to this list.
 * @returns The running schedules, to close when the instance stops; none while outbound work is off.
 *
 * @example The webhook deliveries behind the gate
 * ```typescript
 * const outbound = startOutbound(values.outbound.FORGE_OUTBOUND, report, [
 *   () => startSchedule(webhookSchedule(runtime, registry), { report, signal, now }),
 * ])
 * ```
 */
export function startOutbound(
  outbound: ForgeValues['outbound']['FORGE_OUTBOUND'],
  report: ForgeRuntime['report'],
  starters: readonly (() => RunningSchedule)[]
): readonly RunningSchedule[] {
  if (outbound === 'on') return starters.map((start) => start())
  report({ type: 'failure', code: 'outbound-off', name: 'Error', method: null, route: null, path: null })
  return []
}

/**
 * Starts an instance, each step of the boot in order and each failure after the stores were opened releasing what it took in reverse.
 *
 * @param options - The instance's options.
 * @param values - The environment's values.
 * @param context - The runner's signal and report.
 * @returns The started service, which closes in the instance's order.
 */
async function startForge(
  options: ForgeOptions,
  values: ForgeValues,
  context: Parameters<ServiceDefinition<ForgeEnvironment>['start']>[1]
): Promise<StartedService> {
  const { settings } = options
  const problems = settingsProblems(settings)
  if (problems.length > 0) throw createTypeError(['Invalid Forge settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  checkEnvironment(values, settings)
  const layout = prepareDataDirectory(values.data.FORGE_DATA_DIR)
  const platform = options.platform ?? process.platform
  const now = options.now ?? SYSTEM_CLOCK.now
  const report = context.report
  const git = createGitRunner({
    command: options.git ?? [values.git.FORGE_GIT],
    layout,
    inherited: process.env,
    outbound: { proxy: values.git.FORGE_GIT_PROXY, caFile: values.git.FORGE_GIT_CA_FILE },
    platform,
    killTree: options.killTree ?? defaultKillTree(process.env['SystemRoot']),
    clock: SYSTEM_CLOCK,
    report,
  })
  await checkGitVersion(git)
  const tenant = tenantOf(settings)
  const stores: ForgeStores = options.openStores?.(layout.root, report) ?? openDefaultStores(layout.root, report)
  const releases: (() => Promise<void>)[] = [() => stores.close()]
  const unwind = async (): Promise<void> => {
    for (const release of releases.reverse()) await release()
  }
  try {
    const instance = await bindInstance(layout, stores.metadata, tenant)
    const lease = await takeInstanceLease(stores.keyValue, tenant, { now, sleep, report, signal: context.signal })
    releases.push(() => lease.release())
    const opened = openForgeShield({ own: options.shield, connection: options.shieldConnection, tenant, variables: values.shield, report })
    const { shield } = opened
    if (shield !== null) releases.push(() => shield.close())
    const runtime: ForgeRuntime = freeze({
      options,
      settings,
      tenant,
      limits: limitsOf(settings),
      values,
      layout,
      stores,
      instance,
      lease,
      shield,
      shieldKind: opened.kind,
      git,
      pools: freeze({
        transport: createPool(values.git.FORGE_GIT_CHILDREN, SYSTEM_CLOCK),
        pages: createPool(values.git.FORGE_BROWSE_CHILDREN, SYSTEM_CLOCK),
        background: createPool(1, SYSTEM_CLOCK),
        transfers: createAddressTransfers(),
      }),
      clock: SYSTEM_CLOCK,
      now,
      report,
      signal: context.signal,
    })
    const prepareSteps: PrepareStep[] = []
    const registry = await createRegistry(runtime, prepareSteps)
    const record = refsRecorder(runtime, registry)
    prepareSteps.push((repository) => record(repository, 'reconcile', { actor: null, pusher: { kind: 'unknown' } }))
    const egress = createEgress({
      store: stores.keyValue,
      tenant,
      budgets: {
        address: values.limits.FORGE_ANONYMOUS_BYTES_PER_DAY,
        repository: values.limits.FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR,
        instance: values.limits.FORGE_ANONYMOUS_BYTES_PER_HOUR,
      },
      now,
      shield,
      report,
    })
    releases.push(() => egress.flush())
    const readme = createReadme({ module: options.readmeWorker, clock: SYSTEM_CLOCK, report })
    releases.push(() => readme.close())
    const limits = createLimits(runtime)
    const look = staticParts(settings.site, values.http.FORGE_ORIGIN, {
      ...(options.theme === undefined ? {} : { theme: options.theme }),
      ...(options.marks === undefined ? {} : { marks: options.marks }),
    })
    const signIn = createSignIn(runtime, registry.collections, limits, look.frame)
    const pages = {
      optional: optionalIdentity([signIn.cookie], { challenge: null, ignoreSchemes: ['basic'] }),
      required: requireIdentity([signIn.cookie], { challenge: null, ignoreSchemes: ['basic'] }),
    }
    const bearer = registryToken(
      registry.tokens.registry,
      { scheme: 'Bearer', prefix: tokenPrefixOf(settings) },
      { clock: { ...SYSTEM_CLOCK, now } }
    )
    const api = requireIdentity([signIn.cookie, bearer], { challenge: `Bearer realm="${settings.site.name}"` })
    const backing = openBackups(runtime, registry)
    const extras = { budgets: () => egress.status(), lastBackup: backing.last }
    const transport = optionalIdentity(
      [registryToken(registry.tokens.registry, { scheme: 'Basic', prefix: tokenPrefixOf(settings) }, { clock: { ...SYSTEM_CLOCK, now } })],
      {
        challenge: `Basic realm="${settings.site.name}", charset="UTF-8"`,
      }
    )
    const counters = countersCollection(stores.metadata)
    const handle = await startService(
      {
        port: values.http.PORT,
        ...(values.http.HOST === null ? {} : { host: values.http.HOST }),
        trustedProxyHops: values.http.FORGE_TRUSTED_PROXY_HOPS,
        graceMs: 10000,
        steps: [
          health(),
          readiness({ checks: { store: async () => (await counters.get(tenant, 'instance')) !== null, lease: () => lease.held() } }),
          ...(shield === null ? [] : [excludedClients(shield)]),
          limits.address,
          router({
            ...transportRoutes({ runtime, registry, identity: transport, egress, limits, record }),
            ...signIn.routes,
            ...profileRoutes(runtime, registry, pages, limits, look.frame, signIn.sessions),
            ...pageRoutes({
              runtime,
              registry,
              identities: pages,
              egress,
              limits,
              readme,
              frame: look.frame,
              conventions: conventionsOf(options.conventions),
            }),
            ...look.routes,
            'web.prefer': preferRoute(values.http.FORGE_ORIGIN.startsWith('https:')),
            ...apiRoutes(runtime, api, limits, registryHandlers(runtime, registry, extras)),
            ...apiRoutes(runtime, api, limits, profileHandlers(runtime, registry, signIn.sessions)),
            ...apiRoutes(runtime, api, limits, hookHandlers(runtime, registry)),
            ...apiRoutes(runtime, api, limits, mirrorHandlers(runtime, registry)),
            ...apiRoutes(runtime, api, limits, backupHandlers(backing)),
          }),
          ...(shield === null ? [] : [forgeTripwire(shield, settings.namespaces)]),
        ],
      },
      { report }
    )
    // why: maintenance reconciles and packs what the pass prepared, and a schedule without memory runs its first turn as soon as it is started
    const maintaining = registry.preparation
      .run()
      .then(() => startSchedule(maintenanceSchedule(runtime, registry, record), { report: newsOnly(report), signal: context.signal, now }))
    const renewal = startSchedule(
      { name: 'instance-lease', everyMs: LEASE_RENEW_MS, maxTurnMs: LEASE_RENEW_MS, turn: () => lease.renew() },
      { report: newsOnly(report), signal: context.signal, now }
    )
    const counting = startSchedule(
      { name: 'egress', everyMs: 1000, maxTurnMs: 10000, turn: () => egress.flush() },
      { report: newsOnly(report), signal: context.signal, now }
    )
    // note: Every schedule that contacts another host starts here, behind the one gate: each adds its own function to the list.
    const outbound = startOutbound(values.outbound.FORGE_OUTBOUND, report, [
      () => startSchedule(webhookSchedule(runtime, registry), { report: newsOnly(report), signal: context.signal, now }),
      () => startSchedule(mirrorPullSchedule(runtime, registry, record), { report: newsOnly(report), signal: context.signal, now }),
      () => startSchedule(mirrorPushSchedule(runtime, registry), { report: newsOnly(report), signal: context.signal, now }),
      ...backing.schedules.map((schedule) => () => startSchedule(schedule, { report: newsOnly(report), signal: context.signal, now })),
    ])
    return {
      port: handle.port,
      close: async () => {
        for (const schedule of outbound) await schedule.close()
        await renewal.close()
        await counting.close()
        await (await maintaining).close()
        await handle.close()
        await unwind()
      },
    }
  } catch (error) {
    await unwind()
    throw error
  }
}

/**
 * Defines a Forge instance as `runService` of `@hyperfrontend/server` runs it: its environment, which the runner checks before anything starts, the settings
 * as its immutable section, and the start and stop of every part. Options are checked here, so a mistake is a TypeError where the
 * definition is written.
 *
 * @param options - The settings, and every boundary a consumer may hand in.
 * @returns The definition, with a start bound of 120 s and a stop bound of 30 s.
 *
 * @example An instance's main
 * ```typescript
 * import { defineForge } from '@hyperfrontend/forge/service'
 * import { runService } from '@hyperfrontend/server'
 *
 * void runService(defineForge({ settings, readmeWorker: new URL(import.meta.url) }))
 * ```
 */
export function defineForge(options: ForgeOptions): ServiceDefinition<ForgeEnvironment> {
  checkOptions(options)
  return {
    environment: defineEnvironment(environmentShape(options.settings, options.shield === undefined)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the settings are handed over whole and defaults are never written in
    immutable: options.settings,
    startTimeoutMs: 120000,
    stopTimeoutMs: 30000,
    start: (values, context) => startForge(options, values, context),
  }
}

/**
 * Runs a Forge instance as the whole of a process, for a consumer who installed only this package: `runService` of `@hyperfrontend/server` is inside it.
 *
 * @param options - As `defineForge` takes them.
 * @returns The exit code, once the process has been asked to exit with it.
 *
 * @example A consumer's `forge.mjs`
 * ```typescript
 * import { runForge } from '@hyperfrontend/forge/service'
 *
 * void runForge({ settings, readmeWorker: new URL(import.meta.url) })
 * ```
 */
export function runForge(options: ForgeOptions): Promise<number> {
  return runService(defineForge(options))
}
