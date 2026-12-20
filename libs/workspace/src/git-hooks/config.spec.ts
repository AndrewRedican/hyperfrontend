import { describe, expect, it } from '@hyperfrontend/testing'
import { checkHooks, checkLocalHooks, defineHooks, defineLocalHooks, stepNames } from './config'

/** A step that could run. */
const STEP = { name: 'lint', run: ['hf', 'affected', '-t', 'lint'] }

describe('checkHooks', () => {
  it('answers the configuration it was given', () => {
    const config = { 'pre-push': [{ ...STEP, env: { CI: '1' }, failText: 'no', stageFixed: false, passArgs: true }], push: [] }
    expect(checkHooks(config)).toBe(config)
  })

  it.each([
    ['nothing', null, 'the hooks are an object with a list of steps per hook'],
    ['a list', [], 'the hooks are an object with a list of steps per hook'],
    ['a text', 'pre-push', 'the hooks are an object with a list of steps per hook'],
    [
      'a hook it does not configure',
      { 'post-merge': [] },
      'post-merge is not a hook this configures; the hooks are pre-commit, commit-msg, pre-push, push',
    ],
    ['steps that are not a list', { 'pre-push': STEP }, 'pre-push takes a list of steps'],
    ['a step that is not an object', { 'pre-push': ['lint'] }, 'pre-push: every step needs a name'],
    ['a step without a name', { 'pre-push': [{ run: ['hf'] }] }, 'pre-push: every step needs a name'],
    ['a step whose name a skip could not spell', { 'pre-push': [{ ...STEP, name: 'a,b' }] }, 'pre-push: every step needs a name'],
    ['a field a step does not take', { 'pre-push': [{ ...STEP, parallel: true }] }, 'pre-push: step lint has no field parallel'],
    ['a step without a program', { 'pre-push': [{ name: 'lint' }] }, 'pre-push: step lint needs run'],
    ['a program written as a line', { 'pre-push': [{ ...STEP, run: 'hf lint' }] }, 'pre-push: step lint needs run'],
    ['an empty program', { 'pre-push': [{ ...STEP, run: [] }] }, 'pre-push: step lint needs run'],
    ['a program with no name', { 'pre-push': [{ ...STEP, run: [''] }] }, 'pre-push: step lint needs run'],
    [
      'variables that are not an object',
      { 'pre-push': [{ ...STEP, env: ['CI=1'] }] },
      'pre-push: step lint: env holds variables as strings',
    ],
    ['a variable that is not a text', { 'pre-push': [{ ...STEP, env: { CI: 1 } }] }, 'pre-push: step lint: env holds variables as strings'],
    ['a failure text that is not a text', { 'pre-push': [{ ...STEP, failText: 1 }] }, 'pre-push: step lint: failText is a string'],
    [
      'a stageFixed that is not a flag',
      { 'pre-push': [{ ...STEP, stageFixed: 'yes' }] },
      'pre-push: step lint: stageFixed is true or false',
    ],
    ['a passArgs that is not a flag', { 'pre-push': [{ ...STEP, passArgs: 1 }] }, 'pre-push: step lint: passArgs is true or false'],
    ['a name used twice in a hook', { 'pre-push': [STEP, STEP] }, 'pre-push names the step lint twice'],
  ])('refuses %s', (_, value, message) => {
    expect(() => checkHooks(value)).toThrow(message)
  })
})

describe('checkHooks on the settings of the change requests', () => {
  /** Settings that use every field. */
  const SETTINGS = {
    open: false,
    credentialTimeoutMs: 30_000,
    hosts: { 'code.example.com': { kind: 'forgejo', origin: 'http://code.example.com:3000' }, 'git.example.org': { kind: 'forge' } },
    runState: { origin: 'https://runs.example.com', tenant: 'acme', host: 'github' },
  }

  it('answers a configuration that holds them beside the hooks', () => {
    const config = { 'pre-push': [STEP], changeRequests: SETTINGS }
    expect(checkHooks(config)).toBe(config)
  })

  it.each([
    ['localhost', 'http://localhost:8080'],
    ['an IPv4 loopback address', 'http://127.0.0.1:8080'],
    ['an IPv6 loopback address', 'http://[::1]:8080'],
  ])('takes a run-state service over plain HTTP on %s', (_, origin) => {
    const config = { changeRequests: { runState: { ...SETTINGS.runState, origin } } }
    expect(checkHooks(config)).toBe(config)
  })

  it.each([
    ['settings that are not an object', [], 'changeRequests is an object'],
    ['a field they do not take', { draft: true }, 'changeRequests has no field draft; it takes open, hosts, credentialTimeoutMs, runState'],
    ['an open that is not a flag', { open: 'yes' }, 'changeRequests.open is true or false'],
    [
      'a credential timeout that is not a number',
      { credentialTimeoutMs: '30s' },
      'changeRequests.credentialTimeoutMs is a whole number of milliseconds from 1000 to 120000',
    ],
    ['a credential timeout below a second', { credentialTimeoutMs: 999 }, 'changeRequests.credentialTimeoutMs is a whole number'],
    ['a credential timeout above two minutes', { credentialTimeoutMs: 120_001 }, 'changeRequests.credentialTimeoutMs is a whole number'],
    ['a credential timeout with a fraction', { credentialTimeoutMs: 1500.5 }, 'changeRequests.credentialTimeoutMs is a whole number'],
    ['hosts that are not an object', { hosts: ['code.example.com'] }, 'changeRequests.hosts is an object of hosts by hostname'],
    ['a hostname in capitals', { hosts: { 'Code.example.com': { kind: 'forgejo' } } }, 'every key is a lower-case hostname'],
    ['a hostname with a port', { hosts: { 'code.example.com:3000': { kind: 'forgejo' } } }, 'every key is a lower-case hostname'],
    ['a hostname a URL cannot hold', { hosts: { 'code example': { kind: 'forgejo' } } }, 'every key is a lower-case hostname'],
    ['a host that is not an object', { hosts: { 'code.example.com': 'forgejo' } }, 'changeRequests.hosts.code.example.com is an object'],
    [
      'a field a host does not take',
      { hosts: { 'code.example.com': { kind: 'forgejo', api: '/api' } } },
      'changeRequests.hosts.code.example.com has no field api; it takes kind, origin',
    ],
    [
      'a kind nobody knows',
      { hosts: { 'code.example.com': { kind: 'gitea' } } },
      'changeRequests.hosts.code.example.com.kind is one of github, gitlab, bitbucket, azure-devops, forgejo, forge',
    ],
    ['a host without a kind', { hosts: { 'code.example.com': {} } }, 'changeRequests.hosts.code.example.com.kind is one of'],
    [
      'an origin with a path',
      { hosts: { 'code.example.com': { kind: 'forgejo', origin: 'https://code.example.com/git' } } },
      'changeRequests.hosts.code.example.com.origin is an http: or https: origin',
    ],
    [
      'an origin of another protocol',
      { hosts: { 'code.example.com': { kind: 'forgejo', origin: 'ssh://code.example.com' } } },
      'changeRequests.hosts.code.example.com.origin is an http: or https: origin',
    ],
    [
      'an origin that is no address',
      { hosts: { 'code.example.com': { kind: 'forgejo', origin: 'code.example.com' } } },
      'changeRequests.hosts.code.example.com.origin is an http: or https: origin',
    ],
    ['run-state settings that are not an object', { runState: 'https://runs.example.com' }, 'changeRequests.runState is an object'],
    [
      'a field the run-state settings do not take',
      { runState: { ...SETTINGS.runState, key: 'secret' } },
      'changeRequests.runState has no field key; it takes origin, tenant, host',
    ],
    [
      'a run-state service over plain HTTP off loopback',
      { runState: { ...SETTINGS.runState, origin: 'http://runs.example.com' } },
      'changeRequests.runState.origin is an https: origin, or http: on loopback',
    ],
    [
      'a run-state origin that is not a text',
      { runState: { ...SETTINGS.runState, origin: 443 } },
      'changeRequests.runState.origin is an https: origin, or http: on loopback',
    ],
    [
      'a tenant the service does not take',
      { runState: { ...SETTINGS.runState, tenant: 'Acme' } },
      'changeRequests.runState.tenant is not a name the run-state service takes',
    ],
    [
      'a tenant that is not a text',
      { runState: { ...SETTINGS.runState, tenant: 1 } },
      'changeRequests.runState.tenant is not a name the run-state service takes',
    ],
    [
      'a CI host the service does not take',
      { runState: { ...SETTINGS.runState, host: 'git-hub' } },
      'changeRequests.runState.host is not a name the run-state service takes',
    ],
  ])('refuses %s', (_, settings, message) => {
    expect(() => checkHooks({ changeRequests: settings })).toThrow(message)
  })

  it('never echoes a value it refuses', () => {
    expect(() => checkHooks({ changeRequests: { runState: { ...SETTINGS.runState, tenant: 'Secret-Tenant' } } })).not.toThrow(
      'Secret-Tenant'
    )
  })
})

describe('checkLocalHooks', () => {
  it('answers the preferences it was given', () => {
    const local = { skip: ['pipeline'] }
    expect(checkLocalHooks(local)).toBe(local)
  })

  it('takes a file that skips nothing', () => {
    expect(checkLocalHooks({})).toEqual({})
  })

  it.each([
    ['nothing', undefined, 'the local hooks are an object'],
    ['a skip that is not a list', { skip: 'pipeline' }, 'skip takes a list of step names'],
  ])('refuses %s', (_, value, message) => {
    expect(() => checkLocalHooks(value)).toThrow(message)
  })
})

describe('defineHooks', () => {
  it('answers the hooks it was given', () => {
    expect(defineHooks({ 'pre-commit': [STEP] })).toEqual({ 'pre-commit': [STEP] })
  })

  it('refuses hooks that could not run', () => {
    expect(() => defineHooks({ 'pre-commit': [{ name: 'lint', run: [] }] })).toThrow('needs run')
  })
})

describe('defineLocalHooks', () => {
  it('answers the preferences it was given', () => {
    expect(defineLocalHooks({ skip: ['lint'] })).toEqual({ skip: ['lint'] })
  })
})

describe('stepNames', () => {
  it('names no step after the settings of the change requests', () => {
    expect([...stepNames({ push: [{ name: 'version', run: ['hf'] }], changeRequests: { open: false } })]).toEqual([
      'version',
      'push:version',
    ])
  })

  it('names every step plainly and by its hook', () => {
    expect([...stepNames({ 'pre-commit': [STEP], push: [{ name: 'version', run: ['hf'] }] })]).toEqual([
      'lint',
      'pre-commit:lint',
      'version',
      'push:version',
    ])
  })
})
