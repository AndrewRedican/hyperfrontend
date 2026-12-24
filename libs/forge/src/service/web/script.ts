import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { icon } from './icons'

// note: What the script does to a page that is already whole without it. It is served as written, so it holds no backtick and no dollar sign before a brace.
const BEHAVIOUR = `
var doc = document
var root = doc.documentElement
var kept = new Map()
var floating = null

function each(scope, selector, act) {
  Array.prototype.forEach.call(scope.querySelectorAll(selector), act)
}

function make(tag, className, html) {
  var element = doc.createElement(tag)
  element.className = className
  if (html) element.innerHTML = html
  return element
}

function button(className, name, label) {
  var made = make('button', 'tool ' + className, ICONS[name])
  made.type = 'button'
  made.setAttribute('aria-label', label)
  return made
}

function load(address) {
  if (!kept.has(address)) {
    kept.set(
      address,
      fetch(address, { credentials: 'same-origin' })
        .then(function (answer) {
          if (!answer.ok) throw new Error(String(answer.status))
          return answer.text()
        })
        .catch(function (error) {
          kept.delete(address)
          throw error
        })
    )
  }
  return kept.get(address)
}

function fill(into, address, page) {
  var waiting = setTimeout(function () {
    into.innerHTML = '<div class="wait"></div><div class="wait"></div>'
  }, 150)
  return load(address).then(
    function (html) {
      clearTimeout(waiting)
      into.innerHTML = html
      enhance(into)
    },
    function () {
      clearTimeout(waiting)
      var line = make('p', 'note')
      var link = make('a', '')
      link.href = page
      link.textContent = 'Open its page.'
      line.textContent = 'This could not be loaded. '
      line.append(link)
      into.replaceChildren(line)
    }
  )
}

function drop() {
  if (floating) floating.remove()
  floating = null
}

function float(anchor, address, page) {
  drop()
  var box = anchor.getBoundingClientRect()
  var width = Math.min(608, window.innerWidth - 24)
  floating = make('div', 'peek')
  floating.style.left = window.scrollX + Math.max(12, Math.min(box.left, window.innerWidth - width - 12)) + 'px'
  if (box.bottom > window.innerHeight * 0.6) {
    floating.style.top = window.scrollY + box.top - 6 + 'px'
    floating.style.transform = 'translateY(-100%)'
  } else {
    floating.style.top = window.scrollY + box.bottom + 6 + 'px'
  }
  doc.body.append(floating)
  fill(floating, address, page)
}

function unfolds(row) {
  var name = row.querySelector('.name')
  var said = name.textContent.trim()
  var toggle = button('unfold', 'chevron', 'Unfold ' + said)
  var held = null
  toggle.setAttribute('aria-expanded', 'false')
  toggle.addEventListener('click', function () {
    var open = toggle.getAttribute('aria-expanded') !== 'true'
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', (open ? 'Fold ' : 'Unfold ') + said)
    if (held) {
      held.hidden = !open
      return
    }
    held = make('div', 'held')
    row.append(held)
    fill(held, row.getAttribute('data-fold'), name.href)
  })
  row.prepend(toggle)
  doc.body.classList.add('folds')
}

function peeks(row) {
  var name = row.querySelector('.name')
  var said = name.textContent.trim()
  var address = row.getAttribute('data-peek')
  var toggle = button('peeker', 'peek', 'Preview ' + said)
  var held = null
  var resting = 0
  toggle.setAttribute('aria-expanded', 'false')
  toggle.addEventListener('click', function () {
    var open = toggle.getAttribute('aria-expanded') !== 'true'
    toggle.setAttribute('aria-expanded', String(open))
    drop()
    if (held) {
      held.hidden = !open
      return
    }
    held = make('div', 'peek-in held')
    row.append(held)
    fill(held, address, name.href)
  })
  name.addEventListener('pointerenter', function (event) {
    if (event.pointerType !== 'mouse' || toggle.getAttribute('aria-expanded') === 'true') return
    resting = setTimeout(function () {
      float(name, address, name.href)
    }, 320)
  })
  name.addEventListener('pointerleave', function () {
    clearTimeout(resting)
    drop()
  })
  ;(row.querySelector('.meta') || row).append(toggle)
}

function copies(source) {
  if (!navigator.clipboard) return
  var copy = button('copy', 'copy', 'Copy')
  copy.addEventListener('click', function () {
    navigator.clipboard.writeText(source.textContent).then(function () {
      copy.classList.add('done')
      copy.setAttribute('aria-label', 'Copied')
      setTimeout(function () {
        copy.classList.remove('done')
        copy.setAttribute('aria-label', 'Copy')
      }, 1600)
    })
  })
  source.after(copy)
}

function enhance(scope) {
  each(scope, '.row[data-fold]', unfolds)
  each(scope, '.row[data-peek]', peeks)
  each(scope, '[data-copy]', copies)
}

var looks = ['auto', 'light', 'dark']
var names = { auto: 'automatic', light: 'light', dark: 'dark' }
var look = doc.querySelector('a.look')
if (look) {
  look.addEventListener('click', function (event) {
    var now = looks[(looks.indexOf(root.getAttribute('data-look')) + 1) % 3]
    var next = looks[(looks.indexOf(now) + 1) % 3]
    event.preventDefault()
    doc.cookie = 'forge-look=' + now + '; Path=/; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '')
    root.setAttribute('data-look', now)
    look.href = look.href.replace(/look=[a-z]+/, 'look=' + next)
    look.title = 'Appearance: ' + names[now]
    look.setAttribute('aria-label', 'Appearance: ' + names[now] + '. Switch to ' + names[next] + '.')
  })
}

doc.addEventListener('click', function (event) {
  each(doc, 'details.pop[open], details.origin[open]', function (pop) {
    if (!pop.contains(event.target)) pop.open = false
  })
})
doc.addEventListener('keydown', function (event) {
  if (event.key !== 'Escape') return
  drop()
  each(doc, 'details.pop[open], details.origin[open]', function (pop) {
    pop.open = false
  })
})

enhance(doc)
`

/**
 * The script every page links. A page is whole without it: every link navigates and every switch is a link. With it the switch of the
 * scheme needs no reload, a directory's row unfolds where it is, a file's row previews (floating under a pointer that rests on it, in
 * place from the row's own control for a finger or a key), and an address can be copied.
 */
export const SCRIPT = `(function () {\n'use strict'\nvar ICONS = ${/*#__PURE__*/ stringify({ chevron: icon('chevron'), peek: icon('peek'), copy: icon('copy') })}\n${BEHAVIOUR}})()\n`
