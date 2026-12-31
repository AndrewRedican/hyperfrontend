/**
 * Takes the ratings and problem reports visitors choose to send about the website and its pages, keeps them for a bounded time and answers only the operator.
 * Run as `main.cjs operator <command>`, it is the operator's command against the service running beside it instead.
 *
 * @module service-feedback
 */

import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { runService } from '@hyperfrontend/server'
import config from '../service.config'
import { runOperator } from './operator/command'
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
