import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asCount, asHostName, asUpstreamKey, asUpstreamOrigin, environmentShape } from './environment'

/** What the deployment sets beside the defaults. */
const REQUIRED = {
  GATEWAY_ORIGIN_RUN_STATE: 'http://run-state.railway.internal:8080',
  GATEWAY_HOST_RUN_STATE: 'runs.example',
  GATEWAY_ORIGIN_STATISTICS: 'http://statistics.railway.internal:8080',
  GATEWAY_HOST_STATISTICS: 'stats.example',
  GATEWAY_ORIGIN_FEEDBACK: 'http://feedback.railway.internal:8080',
  GATEWAY_HOST_FEEDBACK: 'feedback.example',
}

describe('environmentShape', () => {
  it('declares where the gateway listens, its count and budgets, each upstream, the shield and the log store', () => {
    expect(defineEnvironment(environmentShape()).variables.map(({ name }) => name)).toEqual([
      'PORT',
      'HOST',
      'GATEWAY_TRUSTED_PROXY_HOPS',
      'GATEWAY_REQUESTS_PER_MINUTE',
      'GATEWAY_BYTES_PER_HOUR_RUN_STATE',
      'GATEWAY_BYTES_PER_HOUR_STATISTICS',
      'GATEWAY_BYTES_PER_HOUR_FEEDBACK',
      'GATEWAY_ORIGIN_RUN_STATE',
      'GATEWAY_HOST_RUN_STATE',
      'GATEWAY_KEY_RUN_STATE',
      'GATEWAY_ORIGIN_STATISTICS',
      'GATEWAY_HOST_STATISTICS',
      'GATEWAY_KEY_STATISTICS',
      'GATEWAY_ORIGIN_FEEDBACK',
      'GATEWAY_HOST_FEEDBACK',
      'GATEWAY_KEY_FEEDBACK',
      'SHIELD_ORIGIN',
      'SHIELD_KEY',
      'LOGS_ORIGIN',
      'LOGS_KEY',
    ])
  })

  it('listens on every interface and believes the two hops of the platform edge unless told otherwise', () => {
    expect(defineEnvironment(environmentShape()).load(REQUIRED).http).toEqual({ PORT: 8080, HOST: '::', GATEWAY_TRUSTED_PROXY_HOPS: 2 })
  })

  it('lets one address make 1200 requests a minute, run-state and statistics send 128 MiB an hour and feedback 16 MiB unless told otherwise', () => {
    expect(defineEnvironment(environmentShape()).load(REQUIRED).limits).toEqual({
      GATEWAY_REQUESTS_PER_MINUTE: 1200,
      GATEWAY_BYTES_PER_HOUR_RUN_STATE: 134217728,
      GATEWAY_BYTES_PER_HOUR_STATISTICS: 134217728,
      GATEWAY_BYTES_PER_HOUR_FEEDBACK: 16777216,
    })
  })

  it('forwards without keys until they are set', () => {
    const { runState, statistics, feedback } = defineEnvironment(environmentShape()).load(REQUIRED)
    expect([runState.GATEWAY_KEY_RUN_STATE, statistics.GATEWAY_KEY_STATISTICS, feedback.GATEWAY_KEY_FEEDBACK]).toEqual([null, null, null])
  })

  it('names every variable it cannot read, and no value', () => {
    const issues = defineEnvironment(environmentShape()).check({
      ...REQUIRED,
      GATEWAY_HOST_RUN_STATE: 'Runs.Example',
      GATEWAY_KEY_STATISTICS: 'short',
    })
    expect(issues).toEqual([
      { name: 'GATEWAY_HOST_RUN_STATE', group: 'runState', problem: 'malformed', expected: 'a lower-case host name without a port' },
      { name: 'GATEWAY_KEY_STATISTICS', group: 'statistics', problem: 'malformed', expected: 'a key of 32 to 512 visible characters' },
    ])
  })

  it('requires each upstream origin and host', () => {
    expect(
      defineEnvironment(environmentShape())
        .check({})
        .map(({ name, problem }) => `${name} ${problem}`)
    ).toEqual([
      'GATEWAY_ORIGIN_RUN_STATE missing',
      'GATEWAY_HOST_RUN_STATE missing',
      'GATEWAY_ORIGIN_STATISTICS missing',
      'GATEWAY_HOST_STATISTICS missing',
      'GATEWAY_ORIGIN_FEEDBACK missing',
      'GATEWAY_HOST_FEEDBACK missing',
    ])
  })
})

describe('asCount', () => {
  it.each([
    ['0', 0],
    ['16', 16],
  ])('reads %s', (raw, count) => {
    expect(asCount(0, 16).read(raw)).toBe(count)
  })

  it.each(['17', '02', '-1', '1.5', ''])('refuses %j', (raw) => {
    expect(asCount(0, 16).read(raw)).toBeUndefined()
  })
})

describe('asUpstreamOrigin', () => {
  it.each([
    ['https://stats.example', 'https://stats.example'],
    ['http://127.0.0.1:9000', 'http://127.0.0.1:9000'],
    ['http://run-state.railway.internal:8080/', 'http://run-state.railway.internal:8080'],
  ])('reads %s', (raw, origin) => {
    expect(asUpstreamOrigin().read(raw)).toBe(origin)
  })

  it.each([
    'http://stats.example',
    'http://railway.internal',
    'http://.railway.internal',
    'https://stats.example/v1',
    'ftp://stats.example',
    'stats.example',
  ])('refuses %s', (raw) => {
    expect(asUpstreamOrigin().read(raw)).toBeUndefined()
  })
})

describe('asHostName', () => {
  it.each(['runs.hyperfrontend.dev', 'localhost', 'a-b.example', `${'a'.repeat(63)}.example`])('reads %s', (raw) => {
    expect(asHostName().read(raw)).toBe(raw)
  })

  it.each([
    'Runs.example',
    'runs.example:443',
    'runs.example.',
    '-runs.example',
    'runs-.example',
    '10.0.0.1',
    '[::1]',
    '',
    `${'a'.repeat(64)}.example`,
    `${'a.'.repeat(126)}ab`,
  ])('refuses %j', (raw) => {
    expect(asHostName().read(raw)).toBeUndefined()
  })
})

describe('asUpstreamKey', () => {
  it('keeps the key behind reveal', () => {
    expect(asUpstreamKey().read('k'.repeat(512))?.reveal()).toBe('k'.repeat(512))
  })

  it.each(['k'.repeat(31), 'k'.repeat(513), `${'k'.repeat(32)} `, `${'k'.repeat(32)}é`])('refuses %j', (raw) => {
    expect(asUpstreamKey().read(raw)).toBeUndefined()
  })
})
