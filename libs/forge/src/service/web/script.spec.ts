import type { ServiceResponse, StepContext } from '@hyperfrontend/server'
import { Script } from 'node:vm'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from './icons'
import { LOOKS, preferRoute } from './prefs'
import { SCRIPT } from './script'

/**
 * Reads the icons the script holds for the controls it makes.
 *
 * @returns Each icon's markup under the name the script asks for it by.
 */
function iconsHeld(): Record<string, string> {
  return parse((/\nvar ICONS = (\{.*\})\n/.exec(SCRIPT) as RegExpExecArray)[1] as string) as Record<string, string>
}

/**
 * Asks the route that keeps a reader's scheme, as a page does without the script.
 *
 * @param secure - Whether the instance is served over `https:`.
 * @returns The cookie the route answers with.
 */
function cookieKept(secure: boolean): string {
  const request = { headers: {}, query: { get: (name: string) => (name === 'look' ? 'dark' : null) } }
  return (preferRoute(secure).handler(request as never, {} as StepContext) as ServiceResponse).headers['Set-Cookie'] as string
}

describe('SCRIPT', () => {
  describe('as a program', () => {
    it('compiles as JavaScript', () => {
      expect(() => new Script(SCRIPT)).not.toThrow()
    })

    it('is one expression and nothing beside it', () => {
      expect(() => new Script(`void (${SCRIPT})`)).not.toThrow()
    })

    it('is a function that takes nothing, in strict mode, called where it is written', () => {
      expect(SCRIPT).toMatch(/^\(function \(\) \{\n'use strict'\n[\s\S]*\n\}\)\(\)\n$/)
    })

    it('holds no backtick and no dollar sign before a brace, so that it is served as it is written', () => {
      expect(SCRIPT).not.toMatch(/`|\$\{/)
    })

    it('sets no property of the window', () => {
      expect(SCRIPT).not.toMatch(/\b(?:window|globalThis|self)\.[A-Za-z_$][\w$]* ?=[^=]/)
    })
  })

  describe('what it never does', () => {
    it.each([
      ['names an address of plain http', /http:\/\//i],
      ['names an address of https', /https:\/\//i],
      ['names an address without its scheme', /['"]\/\/[a-z0-9]/i],
      ['evaluates a text as code', /\beval\b/],
      ['builds a function from a text', /\bFunction\s*\(/],
      ['writes into the document as it is parsed', /\b(?:doc|document)\.write/],
      ['gives a timer a text to run', /set(?:Timeout|Interval)\(\s*['"]/],
      ['imports another script', /\bimport\b|createElement\(\s*['"]script/],
    ])('never %s', (_what, pattern) => {
      expect(SCRIPT).not.toMatch(pattern)
    })

    it('asks only its own origin for what it loads, as the reader who is signed in', () => {
      expect(from(SCRIPT.matchAll(/fetch\(([^)]*)\)/g), (match) => match[1])).toEqual(["address, { credentials: 'same-origin' }"])
    })
  })

  describe('the icons of its controls', () => {
    it.each(['chevron', 'peek', 'copy'] as const)('holds the icon %s as the pages draw it', (name) => {
      expect(iconsHeld()[name]).toBe(icon(name))
    })

    it('holds an icon for every control it makes', () => {
      expect(
        from(SCRIPT.matchAll(/button\('[a-z]+', '([a-z]+)'/g), (match) => match[1] as string).filter(
          (name) => !keys(iconsHeld()).includes(name)
        )
      ).toEqual([])
    })
  })

  describe('what of a page it works on', () => {
    it.each([
      ['the rows of directories that unfold', `'.row[data-fold]'`],
      ['the rows of files that preview', `'.row[data-peek]'`],
      ['the texts that can be copied', `'[data-copy]'`],
      ['the switch of the scheme', `'a.look'`],
      ['the panels that close on a click elsewhere', `'details.pop[open], details.origin[open]'`],
    ])('looks for %s', (_what, selector) => {
      expect(SCRIPT).toContain(selector)
    })

    it('goes through the schemes in the order the pages do', () => {
      expect(SCRIPT).toContain(`var looks = [${LOOKS.map((look) => `'${look}'`).join(', ')}]\n`)
    })

    it('keeps the scheme in the cookie the route without it sets', () => {
      expect(SCRIPT).toContain(`'forge-look=' + now + '${cookieKept(false).replace('forge-look=dark', '')}'`)
    })

    it('marks the cookie for https alone on an instance served over it, as the route does', () => {
      expect(SCRIPT).toContain(`(location.protocol === 'https:' ? '${cookieKept(true).slice(cookieKept(false).length)}' : '')`)
    })
  })
})
