// context: a module that calls the command as the installed file does, so a spec can start it as the README render worker an instance starts
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { forgeCommand } from '../commands/command'
import { isReadmeWorker } from '../web/readme-worker'

/** This module, as the `module` option of the command names it. */
export const COMMAND_MODULE = createURL(import.meta.url)

// why: a spec imports the address above on its own thread, where the command must not run
if (isReadmeWorker()) await forgeCommand({ argv: [], module: COMMAND_MODULE })
