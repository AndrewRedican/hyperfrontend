import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { defineGateway } from './gateway'

/** The service as the runner runs it: the definition, given the process's own clock. */
export const service = defineGateway({ now: dateNow })
