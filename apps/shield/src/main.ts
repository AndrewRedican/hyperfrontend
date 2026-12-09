/**
 * Holds one list of excluded clients for every service: offences reported by the services, exclusions decided by one policy with reason codes, served back to them and pushed to the platform's edge.
 * Run as `main.cjs operator <command>`, it is the operator's command against the shield running beside it instead.
 *
 * @module service-shield
 */

import { runService } from '@hyperfrontend/server'
import config from '../service.config'
import { runOperator } from './operator'
import { service } from './service'

if (process.argv[2] === 'operator') {
  void runOperator(process.argv.slice(3), {
    settings: config.immutable,
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    write: (line) => void process.stdout.write(`${line}\n`),
  }).then((code) => {
    process.exitCode = code
  })
} else {
  void runService(service)
}
