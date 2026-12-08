/**
 * Code reaches the repository's host only through an adapter: outside one, no text of the code
 * names what is one provider's alone. A CI host's own variable, a workflow command, a host's own
 * directory, a page of a repository on a known host other than the repository's home, and a
 * provider's path shape are reported wherever a string, a template, JSX text or an identifier
 * holds them; the words are the host vocabulary's, so this rule spells none of them. Comments, and
 * the sources of imports and exports, are not read. The adapter directories and the few files that
 * must name the host are the `exceptions` option, workspace-relative.
 *
 * @module rules/workspace/no-host-outside-adapter
 */

import type { Node, RuleContext, TemplateValue } from '@hyperfrontend/linter'
import { dirname, posix, relative, sep } from 'node:path'
import { HOSTNAMES, repositoryOfPage } from '@hyperfrontend/forge/hosts'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { parseURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { defineRule } from '@hyperfrontend/linter'
import { HOST_VOCABULARY } from '@hyperfrontend/pipeline/host'
import { workspaceRootOf } from '@hyperfrontend/workspace/lint'

/** The rule's options. */
interface HostOptions {
  /** Workspace-relative files the rule does not read, and directories, each ending in a slash, whose files it does not read. */
  readonly exceptions?: readonly string[]
}

/**
 * Whether a character continues a name: a letter, a digit or an underscore.
 *
 * @param character - One character, or undefined past either end of the text
 * @returns True for a character a name is written with
 */
function isNameCharacter(character: string | undefined): boolean {
  return character !== undefined && /^\w$/.test(character)
}

/**
 * The first variable of a CI host a text names: a prefix the vocabulary lists, where a name
 * starts, with the capitals, digits and underscores that follow it.
 *
 * @param text - The text read
 * @returns The variable's name, or undefined when the text names none
 */
function hostVariableIn(text: string): string | undefined {
  for (const prefix of HOST_VOCABULARY.variablePrefixes) {
    for (let at = text.indexOf(prefix); at !== -1; at = text.indexOf(prefix, at + 1)) {
      if (isNameCharacter(text[at - 1])) continue
      let end = at + prefix.length
      while (end < text.length && /^[A-Z0-9_]$/.test(text[end] as string)) end += 1
      return text.slice(at, end)
    }
  }
  return undefined
}

/**
 * The first workflow command a text writes: `::` and a command the vocabulary lists, where the
 * command's name ends.
 *
 * @param text - The text read
 * @returns The command with its leading `::`, or undefined when the text writes none
 */
function workflowCommandIn(text: string): string | undefined {
  for (const name of HOST_VOCABULARY.workflowCommands) {
    const command = `::${name}`
    for (let at = text.indexOf(command); at !== -1; at = text.indexOf(command, at + 1)) {
      if (!isNameCharacter(text[at + command.length])) return command
    }
  }
  return undefined
}

/**
 * A text without the slashes it ends with.
 *
 * @param text - An address, or any text that may end in slashes
 * @returns The text up to its last character that is no slash
 */
function withoutTrailingSlashes(text: string): string {
  let end = text.length
  while (end > 0 && text[end - 1] === '/') end -= 1
  return text.slice(0, end)
}

/** An address written out in full. */
const ADDRESS = /https?:\/\/[^\s"'`<>()]+/g

/** The kinds whose string child is a module's name, which the rule does not read. */
const MODULE_SOURCES = createSet([
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportAllDeclaration',
  'ImportExpression',
  'TSExternalModuleReference',
])

/**
 * Whether a hostname is a provider's: one the address model knows a provider by, or a name under it
 * or under a domain a provider serves its interfaces from. A site a provider merely hosts, under a
 * domain of its own, is not.
 *
 * @param hostname - The hostname, in lower case
 * @returns True for a provider's hostname
 */
function isProviderHost(hostname: string): boolean {
  return [...HOSTNAMES.keys(), ...HOST_VOCABULARY.serviceDomains].some((known) => hostname === known || hostname.endsWith(`.${known}`))
}

/**
 * Whether an address is on a provider's host and is no repository's home page.
 *
 * @param address - An address written out in full
 * @returns True for a page, an interface or a file a provider serves
 */
function isProviderPage(address: string): boolean {
  const url = parseURL(address)
  if (url === null || !isProviderHost(url.hostname)) return false
  const path = withoutTrailingSlashes(`${url.origin}${url.pathname}`)
  const home = path.endsWith('.git') ? path.slice(0, -'.git'.length) : path
  return repositoryOfPage(home)?.base !== home
}

/**
 * What a text names that is a provider's alone.
 *
 * @param text - The text of a string, a template part, JSX text or an identifier
 * @returns The name and why it is a provider's, or null when the text names none
 */
export function providerNameIn(text: string): string | null {
  const variable = hostVariableIn(text)
  if (variable !== undefined) return `'${variable}' is a CI host's own variable`
  const command = workflowCommandIn(text)
  if (command !== undefined) return `'${command}' is a CI host's workflow command`
  const directory = HOST_VOCABULARY.directories.find((name) => text.includes(name))
  if (directory !== undefined) return `'${directory}' is a host's own directory`
  const page = (text.match(ADDRESS) ?? []).find(isProviderPage)
  if (page !== undefined) return `'${page}' is a page of a repository host`
  const shape = HOST_VOCABULARY.pathShapes.find((segment) => text.includes(segment))
  return shape === undefined ? null : `'${shape}' is a repository host's path shape`
}

/**
 * Whether the options leave a file out: it is listed, or lies under a listed directory.
 *
 * @param path - The file's absolute path
 * @param exceptions - The workspace-relative files and directories left out
 * @returns True when the file is not read
 */
function isException(path: string, exceptions: readonly string[]): boolean {
  const root = workspaceRootOf(dirname(path))
  if (root === null) return false
  const file = relative(root, path).split(sep).join(posix.sep)
  return exceptions.some((exception) => (exception.endsWith('/') ? file.startsWith(exception) : file === exception))
}

export default defineRule<HostOptions | undefined, Node>({
  id: 'workspace/no-host-outside-adapter',
  language: 'code',
  fixable: false,
  create(context: RuleContext<HostOptions | undefined, Node>) {
    if (isException(context.file.path, context.options?.exceptions ?? [])) return {}
    const check = (node: Node, text: string): void => {
      const named = providerNameIn(text)
      if (named === null) return
      context.report({
        start: node.start,
        end: node.end,
        message: `${named}: reach the host through an adapter, which takes it from the host description or the address model and hands it in.`,
      })
    }
    return {
      Literal(node) {
        if (typeof node.value !== 'string' || (node.parent !== null && MODULE_SOURCES.has(node.parent.kind))) return
        check(node, node.value)
      },
      TemplateElement(node) {
        check(node, (node.value as TemplateValue).raw)
      },
      JSXText(node) {
        check(node, node.value as string)
      },
      Identifier(node) {
        check(node, node.name as string)
      },
    }
  },
})
