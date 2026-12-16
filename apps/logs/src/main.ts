/**
 * Keeps every service's lines for a bounded time in one private place: sent by the services as they write them, each under the name of its own key, and read by the operator.
 * Run as `main.cjs operator <command>`, it is the operator's command against the service running beside it instead.
 *
 * @module service-logs
 */

import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { runService } from '@hyperfrontend/server'
import config from '../service.config'
import { runOperator } from './operator'
import { service } from './service'

if (process.argv[2] === 'operator') {
  void runOperator(process.argv.slice(3), {
    settings: config.immutable,
    env: process.env,
    now: dateNow,
    fetch: (url, init) => fetch(url, init),
    write: (line) => void process.stdout.write(`${line}\n`),
  }).then((code) => {
    process.exitCode = code
  })
} else {
  void runService(service)
}
