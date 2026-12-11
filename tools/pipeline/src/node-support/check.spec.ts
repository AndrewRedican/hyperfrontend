import { describe, expect, it } from '@hyperfrontend/testing'
import { PINS, pkg, POLICY, TODAY } from './__test-utils__/samples'
import { bindingsOf, checkSupport } from './check'

const BOUND = { command: true, engine: '>=22.24.0' }
const NO_LATER_LINE = { ...POLICY, lines: POLICY.lines.slice(0, 1) }
const PINS_ON_NEXT_LINE = { ...PINS, generated: '>=24.24.0' }

describe('bindingsOf', () => {
  it('binds a package by its command, by a built-in it imports and by a dependency that is bound, however far down', () => {
    expect(
      bindingsOf([
        pkg('host', { dependencies: ['@hyperfrontend/protocol', '@hyperfrontend/strings'] }),
        pkg('protocol', { dependencies: ['@hyperfrontend/crypto'] }),
        pkg('crypto', { builtin: { file: 'libs/crypto/src/node.ts', module: 'node:crypto' } }),
        pkg('cli', { command: true, builtin: { file: 'libs/cli/src/main.ts', module: 'node:fs' } }),
        pkg('strings'),
      ])
    ).toEqual([
      {
        name: '@hyperfrontend/host',
        reason: 'it depends on @hyperfrontend/protocol, which runs on Node.js',
        through: '@hyperfrontend/protocol',
      },
      {
        name: '@hyperfrontend/protocol',
        reason: 'it depends on @hyperfrontend/crypto, which runs on Node.js',
        through: '@hyperfrontend/crypto',
      },
      { name: '@hyperfrontend/crypto', reason: 'libs/crypto/src/node.ts imports node:crypto', through: null },
      { name: '@hyperfrontend/cli', reason: 'it declares a command', through: null },
      { name: '@hyperfrontend/strings', reason: null, through: null },
    ])
  })
})

describe('checkSupport', () => {
  it('finds nothing where every package that runs on Node.js sits on a maintained line and the pins agree', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', BOUND), pkg('strings')], pins: PINS, today: TODAY })
    ).toEqual([])
  })

  it.each([
    ['none', null],
    ['a range it cannot read', '^22.24.0 || >=24.24.0'],
  ])('fails a package that runs on Node.js and declares %s as its floor', (_what, engine) => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', { command: true, engine })], pins: PINS, today: TODAY })
    ).toEqual([
      {
        severity: 'error',
        subject: '@hyperfrontend/cli',
        message:
          'runs on Node.js (it declares a command) and declares no floor the check can read. Its engines.node must be >=major.minor.patch.',
      },
    ])
  })

  it('fails a floor on a line the policy does not list, and names the oldest maintained floor', () => {
    expect(checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', { command: true })], pins: PINS, today: TODAY })).toEqual(
      [
        {
          severity: 'error',
          subject: '@hyperfrontend/cli',
          message:
            'runs on Node.js (it declares a command) and declares >=18.0.0: Node.js 18 is not a Long Term Support line node-support.json lists. Declare >=22.24.0.',
        },
      ]
    )
  })

  it('fails a floor below the lowest release its line accepts', () => {
    expect(
      checkSupport({
        applications: [],
        policy: POLICY,
        packages: [pkg('cli', { command: true, engine: '>=22.18.0' })],
        pins: PINS,
        today: TODAY,
      })
    ).toEqual([
      {
        severity: 'error',
        subject: '@hyperfrontend/cli',
        message:
          'runs on Node.js (it declares a command) and declares >=22.18.0: that is below 22.24.0, the lowest release of Node.js 22 this workspace accepts. Declare >=22.24.0.',
      },
    ])
  })

  it('says nothing of a line thirty-one days before its end of life', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', BOUND)], pins: PINS_ON_NEXT_LINE, today: '2027-03-30' })
    ).toEqual([])
  })

  it('warns from thirty days before a line reaches its end of life, and names the next line', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', BOUND)], pins: PINS_ON_NEXT_LINE, today: '2027-03-31' })
    ).toEqual([
      {
        severity: 'warning',
        subject: '@hyperfrontend/cli',
        message:
          'runs on Node.js (it declares a command) and declares >=22.24.0: Node.js 22 reaches end of life on 2027-04-30, and from that day this is an error. Declare >=24.24.0.',
      },
    ])
  })

  it('fails from the day a line reaches its end of life', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [pkg('cli', BOUND)], pins: PINS_ON_NEXT_LINE, today: '2027-04-30' })
    ).toEqual([
      {
        severity: 'error',
        subject: '@hyperfrontend/cli',
        message:
          'runs on Node.js (it declares a command) and declares >=22.24.0: Node.js 22 reached end of life on 2027-04-30. Declare >=24.24.0.',
      },
    ])
  })

  it('asks for the next line in the policy file where it lists none to move to', () => {
    expect(
      checkSupport({
        applications: [],
        policy: NO_LATER_LINE,
        packages: [pkg('cli', BOUND)],
        pins: { pin: '22.24.0', engine: '>=22.24.0', container: '22.24.0', generated: '>=22.24.0' },
        today: '2027-04-30',
      })
    ).toEqual([
      {
        severity: 'error',
        subject: '@hyperfrontend/cli',
        message:
          "runs on Node.js (it declares a command) and declares >=22.24.0: Node.js 22 reached end of life on 2027-04-30. node-support.json lists no line to move to: copy the next Long Term Support line from Node's schedule into it first.",
      },
      {
        severity: 'error',
        subject: 'libs/workspace/src/generators/shared/node-floor.ts',
        message:
          "gives a new package >=22.24.0: Node.js 22 reached end of life on 2027-04-30. node-support.json lists no line to move to: copy the next Long Term Support line from Node's schedule into it first.",
      },
      {
        severity: 'error',
        subject: '.nvmrc',
        message:
          "pins Node.js 22.24.0: Node.js 22 reached end of life on 2027-04-30. node-support.json lists no line to move to: copy the next Long Term Support line from Node's schedule into it first.",
      },
    ])
  })

  it('holds each alternative of an application to a listed line and to the lowest release that line accepts', () => {
    expect(
      checkSupport({
        applications: [
          { manifest: 'apps/demos/clock/package.json', engine: '^22.18.0 || >=24.12.0' },
          { manifest: 'apps/demos/old/package.json', engine: '^20.19.0 || >=22.24.0' },
          { manifest: 'apps/demos/loose/package.json', engine: '22.x || >=24' },
        ],
        policy: POLICY,
        packages: [],
        pins: PINS,
        today: TODAY,
      })
    ).toEqual([
      {
        severity: 'error',
        subject: 'apps/demos/clock/package.json',
        message:
          'names ^22.18.0 in its engines.node: that is below 22.24.0, the lowest release of Node.js 22 this workspace accepts. Drop the alternative, or name 22.24.0 or a later release of its line in its place.',
      },
      {
        severity: 'error',
        subject: 'apps/demos/clock/package.json',
        message:
          'names >=24.12.0 in its engines.node: that is below 24.24.0, the lowest release of Node.js 24 this workspace accepts. Drop the alternative, or name 24.24.0 or a later release of its line in its place.',
      },
      {
        severity: 'error',
        subject: 'apps/demos/old/package.json',
        message:
          'names ^20.19.0 in its engines.node: Node.js 20 is not a Long Term Support line node-support.json lists. Drop the alternative, or name 22.24.0 or a later release of its line in its place.',
      },
      {
        severity: 'error',
        subject: 'apps/demos/loose/package.json',
        message:
          'declares engines.node 22.x || >=24, which the check cannot read. Spell each alternative ^major.minor.patch or >=major.minor.patch.',
      },
      {
        severity: 'error',
        subject: 'apps/demos/loose/package.json',
        message:
          'declares engines.node 22.x || >=24, which the check cannot read. Spell each alternative ^major.minor.patch or >=major.minor.patch.',
      },
    ])
  })

  it.each([
    ['warns', '2027-03-31', 'warning', 'Node.js 22 reaches end of life on 2027-04-30, and from that day this is an error'],
    ['fails', '2027-04-30', 'error', 'Node.js 22 reached end of life on 2027-04-30'],
  ] as const)('%s an application of an alternative on a line that ends, on %s', (_verb, today, severity, problem) => {
    expect(
      checkSupport({
        applications: [{ manifest: 'apps/demos/clock/package.json', engine: '^22.24.0 || >=24.24.0' }],
        policy: POLICY,
        packages: [],
        pins: PINS_ON_NEXT_LINE,
        today,
      })
    ).toEqual([
      {
        severity,
        subject: 'apps/demos/clock/package.json',
        message: `names ^22.24.0 in its engines.node: ${problem}. Drop the alternative, or name 24.24.0 or a later release of its line in its place.`,
      },
    ])
  })

  it.each([
    ['names none', null],
    ['names a range the check cannot read', '^22.24.0'],
  ])('fails a generator source that %s as the default floor', (_what, generated) => {
    expect(checkSupport({ applications: [], policy: POLICY, packages: [], pins: { ...PINS, generated }, today: TODAY })).toEqual([
      {
        severity: 'error',
        subject: 'libs/workspace/src/generators/shared/node-floor.ts',
        message: 'must hold the default engines.node as >=major.minor.patch.',
      },
    ])
  })

  it('holds the floor the generators give a new package to the policy', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [], pins: { ...PINS, generated: '>=18.0.0' }, today: TODAY })
    ).toEqual([
      {
        severity: 'error',
        subject: 'libs/workspace/src/generators/shared/node-floor.ts',
        message:
          'gives a new package >=18.0.0: Node.js 18 is not a Long Term Support line node-support.json lists. Make the default >=22.24.0.',
      },
    ])
  })

  it('fails a floor below the floor of a dependency, whether or not either runs on Node.js', () => {
    expect(
      checkSupport({
        applications: [],
        policy: POLICY,
        packages: [
          pkg('strings', { dependencies: ['@hyperfrontend/lists', '@hyperfrontend/elsewhere', '@hyperfrontend/floorless'] }),
          pkg('lists', { engine: '>=20.1.0' }),
          pkg('floorless', { engine: null, dependencies: ['@hyperfrontend/lists'] }),
        ],
        pins: PINS,
        today: TODAY,
      })
    ).toEqual([
      {
        severity: 'error',
        subject: '@hyperfrontend/strings',
        message:
          "declares >=18.0.0, below the >=20.1.0 of @hyperfrontend/lists, which it depends on. A floor is never below a dependency's.",
      },
    ])
  })

  it.each([
    ['is missing', null],
    ['names no release', 'lts/krypton'],
  ])('fails a version file that %s, before anything else is held against it', (_what, pin) => {
    expect(checkSupport({ applications: [], policy: POLICY, packages: [], pins: { ...PINS, pin }, today: TODAY })).toEqual([
      { severity: 'error', subject: '.nvmrc', message: 'must name one release of Node.js, major.minor.patch.' },
    ])
  })

  it('holds the pinned release to the policy, and the root manifest and the development container to the pin', () => {
    expect(
      checkSupport({
        applications: [],
        policy: POLICY,
        packages: [],
        pins: { ...PINS, pin: '24.18.0', engine: '>=24.0.0', container: '24.24.0' },
        today: TODAY,
      })
    ).toEqual([
      {
        severity: 'error',
        subject: '.nvmrc',
        message:
          'pins Node.js 24.18.0: that is below 24.24.0, the lowest release of Node.js 24 this workspace accepts. Pin 24.24.0 or a later release of its line.',
      },
      {
        severity: 'error',
        subject: 'package.json',
        message: 'declares engines.node >=24.0.0; it must be >=24.18.0, the release .nvmrc pins.',
      },
      {
        severity: 'error',
        subject: '.devcontainer/devcontainer.json',
        message: 'installs Node.js 24.24.0; it must install 24.18.0, the release .nvmrc pins.',
      },
    ])
  })

  it('fails a root manifest and a development container that name no release', () => {
    expect(
      checkSupport({ applications: [], policy: POLICY, packages: [], pins: { ...PINS, engine: null, container: null }, today: TODAY })
    ).toEqual([
      {
        severity: 'error',
        subject: 'package.json',
        message: 'declares engines.node nowhere; it must be >=24.24.0, the release .nvmrc pins.',
      },
      {
        severity: 'error',
        subject: '.devcontainer/devcontainer.json',
        message: 'installs Node.js without naming a release; it must install 24.24.0, the release .nvmrc pins.',
      },
    ])
  })
})
