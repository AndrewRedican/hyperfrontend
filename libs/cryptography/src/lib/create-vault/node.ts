import { decrypt } from '../decrypt/node'
import { encrypt } from '../encrypt/node'
import { getRandomValues } from '../get-random-values/node'
import { createValueCreator } from './create-value-creator'

export const createVault = /*#__PURE__*/ createValueCreator(getRandomValues, encrypt, decrypt)
