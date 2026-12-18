import { endWithMount } from './component.js'

// Keyboard shortcuts: one keydown listener on the document serves every binding of the app, the
// shortcuts() of components and the `keys` of standard buttons alike. The newest binding that
// matches runs first. A key that a focused control takes for itself (typing in a field, Space on a
// button, the arrows of a slider) and a key that a component already handled (defaultPrevented)
// never reach a shortcut, and while a modal dialog is open only the bindings inside it run.

const NAMED = {
  space: ' ',
  esc: 'Escape',
  plus: '+',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  del: 'Delete',
}

const MODIFIERS = {
  mod: 'mod',
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  option: 'alt',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
}

let apple = null

/** True on macOS and iOS, where Mod is the Command key. */
export const isApple = () =>
  (apple ??= /mac|iphone|ipad|ipod/i.test(
    globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? '',
  ))

const parseCombo = (text) => {
  const parts =
    text === '+'
      ? ['+']
      : text.endsWith('++')
        ? [...text.slice(0, -2).split('+'), '+']
        : text.split('+')
  const raw = parts.pop()
  const combo = { ctrl: false, meta: false, alt: false, shift: false, key: '' }
  for (const part of parts) {
    const modifier = MODIFIERS[part.toLowerCase()]
    if (!modifier) throw new Error(`imp: shortcuts - '${part}' in '${text}' is not a modifier`)
    if (modifier === 'mod') combo[isApple() ? 'meta' : 'ctrl'] = true
    else combo[modifier] = true
  }
  const key = NAMED[raw.toLowerCase()] ?? raw
  if (!key) throw new Error(`imp: shortcuts - '${text}' names no key`)
  combo.key = key.length === 1 ? key.toLowerCase() : key
  return combo
}

/**
 * The combinations of a keys text: alternatives split by spaces, as in aria-keyshortcuts
 * ('Space K'), each modifiers and a key joined by '+' ('Shift+Mod+Z').
 */
export const parseKeys = (keys) => {
  if (typeof keys !== 'string' || !keys.trim()) {
    throw new Error(`imp: shortcuts - keys must be a text like 'Mod+Z' or 'Space K'`)
  }
  return keys.trim().split(/\s+/).map(parseCombo)
}

const LETTER = /^[a-z0-9]$/

// A single character other than a letter or a digit ('?', '+', ',') takes Shift on some layouts and
// not on others, so its combination ignores Shift.
const shiftMatters = (key) => key.length > 1 || LETTER.test(key)

const codeOf = (key) => (/^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : `Digit${key}`)

const matchesCombo = (combo, event) => {
  if (event.ctrlKey !== combo.ctrl || event.metaKey !== combo.meta || event.altKey !== combo.alt)
    return false
  if (shiftMatters(combo.key) && event.shiftKey !== combo.shift) return false
  const key = event.key ?? ''
  if (key.length > 1) return key === combo.key
  if (key.toLowerCase() === combo.key) return true
  // Another script, or Alt on Apple, changes the character: a letter or a digit matches its place.
  return LETTER.test(combo.key) && !/^[\x20-\x7e]$/.test(key) && event.code === codeOf(combo.key)
}

const ARIA = { ctrl: 'Control', meta: 'Meta', alt: 'Alt', shift: 'Shift' }

/** The keys text in the form of aria-keyshortcuts: 'Mod+Z' is 'Control+Z', or 'Meta+Z' on Apple. */
export const ariaKeys = (keys) =>
  parseKeys(keys)
    .map((combo) =>
      [
        ...['ctrl', 'alt', 'shift', 'meta'].filter((m) => combo[m]).map((m) => ARIA[m]),
        combo.key === ' ' ? 'Space' : combo.key.length === 1 ? combo.key.toUpperCase() : combo.key,
      ].join('+'),
    )
    .join(' ')

const ACTIVATES = new Set(['button', 'a', 'summary', 'select'])
const ACTIVATING_ROLES =
  /^(button|link|checkbox|radio|switch|menuitem|menuitemcheckbox|menuitemradio|tab|option|treeitem)$/
const NOT_TEXT = new Set([
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'file',
  'image',
  'color',
])
const RANGE_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

// Whether the focused element takes this key for itself.
const takenByTarget = (target, event) => {
  if (!(target instanceof Element)) return false
  if (target.isContentEditable || target.localName === 'textarea') return true
  if (target.localName === 'input') {
    const type = (target.getAttribute('type') ?? 'text').toLowerCase()
    if (type === 'range') return RANGE_KEYS.has(event.key)
    if (!NOT_TEXT.has(type)) return true
  }
  if (event.key !== ' ' && event.key !== 'Enter') return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  return (
    ACTIVATES.has(target.localName)
    || target.localName === 'input'
    || ACTIVATING_ROLES.test(target.getAttribute('role') ?? '')
  )
}

// The parent across shadow roots.
const parentOf = (node) => node.parentNode ?? (node instanceof ShadowRoot ? node.host : null)

const isInside = (node, ancestor) => {
  for (let at = node; at; at = parentOf(at)) if (at === ancestor) return true
  return false
}

const modalIn = (path) => path.find((node) => node instanceof Element && node.matches?.(':modal'))

const bindings = []
let listening = false

const onKeydown = (event) => {
  if (event.defaultPrevented || event.isComposing || event.key === 'Dead') return
  const path = event.composedPath()
  if (takenByTarget(path[0], event)) return
  const modal = modalIn(path)
  for (let i = bindings.length - 1; i >= 0; i--) {
    const binding = bindings[i]
    if (!binding.combos.some((combo) => matchesCombo(combo, event))) continue
    if (modal && !isInside(binding.owner, modal)) continue
    if (binding.run(event) === false) continue
    event.preventDefault()
    return
  }
}

/**
 * Adds a binding to the document listener: `run(event)` for a key of `keys` while `owner` is in the
 * page. A run that returns false lets the key go on to the next binding. Returns the remove.
 */
export const bindKeys = (owner, keys, run) => {
  const binding = { owner, combos: parseKeys(keys), run }
  bindings.push(binding)
  if (!listening) {
    listening = true
    document.addEventListener('keydown', onKeydown)
  }
  return () => {
    const index = bindings.indexOf(binding)
    if (index >= 0) bindings.splice(index, 1)
  }
}

/**
 * shortcuts(self, { 'Mod+Z': undo, 'Space K': togglePlay }) - keyboard shortcuts for as long as
 * the component is in the page. A run gets the keydown event; one that returns false leaves the key
 * to the next binding and to the browser. Returns the stop that removes them sooner.
 */
export const shortcuts = (self, map) => {
  if (map === null || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error(`imp: shortcuts(self, map) - map is an object of keys and functions`)
  }
  const stops = Object.entries(map).map(([keys, run]) => {
    if (typeof run !== 'function') {
      throw new Error(`imp: shortcuts - the value of '${keys}' must be a function`)
    }
    return bindKeys(self.host, keys, run)
  })
  const stop = () => {
    for (const remove of stops.splice(0)) remove()
  }
  endWithMount(self, 'shortcuts(self, map)', stop)
  return stop
}
