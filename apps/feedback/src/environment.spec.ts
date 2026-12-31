import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { asDirectory, asGatewayKey, asOperatorKey, environmentShape } from './environment'

describe('environmentShape', () => {
  it('declares the variables the service reads', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)).toEqual([
      'PORT',
      'HOST',
      'FEEDBACK_GATEWAY_KEY',
      'FEEDBACK_ALLOWED_ORIGINS',
      'FEEDBACK_DATA_DIR',
      'FEEDBACK_OPERATOR_KEY',
      'SHIELD_ORIGIN',
      'SHIELD_KEY',
      'LOGS_ORIGIN',
      'LOGS_KEY',
    ])
  })
})

describe('the readers', () => {
  it.each([
    ['an absolute directory', () => asDirectory().read('/data'), '/data'],
    ['a relative directory', () => asDirectory().read('data'), undefined],
    [
      'a gateway key',
      () => asGatewayKey().read('a-gateway-key-of-at-least-32-characters')?.reveal(),
      'a-gateway-key-of-at-least-32-characters',
    ],
    ['a gateway key with a space', () => asGatewayKey().read('a gateway key of at least 32 characters'), undefined],
    ['an operator key', () => asOperatorKey().read('k'.repeat(32))?.reveal(), 'k'.repeat(32)],
    ['a short operator key', () => asOperatorKey().read('short'), undefined],
  ])('reads %s', (_case, read, expected) => {
    expect(read()).toBe(expected)
  })
})
