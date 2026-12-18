import { component, mount, shortcuts } from 'imp'
import { div, input } from 'imp/html'
import { button } from 'imp/std'
import { kbd } from 'imp/std/display'
import { initState } from 'imp/state'
import { beforeEach, expect, test } from 'imp/test'
import { renderedText } from './shadow.js'

beforeEach(() => document.body.replaceChildren())

const press = (key, extra = {}, target = document.body) => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...extra,
  })
  target.dispatchEvent(event)
  return event
}

const host = (name, setup) => {
  const element = component(name, { setup: (self) => setup(self) ?? div('x') })()
  mount(document.body, element)
  return element
}

const apple = /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform ?? navigator.platform)
const mod = apple ? { metaKey: true } : { ctrlKey: true }

test('shortcuts run on their keys and prevent the default', () => {
  const runs = []
  host('keys-basic', (self) =>
    shortcuts(self, {
      'Mod+Z': () => runs.push('undo'),
      'Shift+Mod+Z Mod+Y': () => runs.push('redo'),
      'Space K': () => runs.push('play'),
      '?': () => runs.push('help'),
    }),
  )
  expect(press('z', mod).defaultPrevented).toEqual(true)
  press('Z', { ...mod, shiftKey: true })
  press('y', mod)
  press(' ')
  press('k')
  press('?', { shiftKey: true })
  expect(press('z').defaultPrevented).toEqual(false)
  expect(runs).toEqual(['undo', 'redo', 'redo', 'play', 'play', 'help'])
})

test('a letter matches its place on another script, and a run that returns false lets the key go', () => {
  const runs = []
  host('keys-script', (self) => {
    shortcuts(self, { K: () => runs.push('first') })
    shortcuts(self, { K: () => false })
  })
  const event = press('л', { code: 'KeyK' })
  expect(runs).toEqual(['first'])
  expect(event.defaultPrevented).toEqual(true)
})

test('a field keeps its keys, and a handled key reaches no shortcut', () => {
  const runs = []
  let field = null
  host('keys-field', (self) => {
    shortcuts(self, { K: () => runs.push('k'), ArrowLeft: () => runs.push('left') })
    field = input({ type: 'text' })
    return div(field)
  })
  press('k', {}, field)
  const handled = new KeyboardEvent('keydown', {
    key: 'ArrowLeft',
    bubbles: true,
    cancelable: true,
  })
  handled.preventDefault()
  document.body.dispatchEvent(handled)
  expect(runs).toEqual([])
})

test('Space on a focused button clicks the button, not the shortcut', () => {
  const runs = []
  let control = null
  host('keys-button-target', (self) => {
    shortcuts(self, { Space: () => runs.push('play') })
    control = document.createElement('button')
    return div(control)
  })
  press(' ', {}, control)
  expect(runs).toEqual([])
  press(' ', {}, document.body)
  expect(runs).toEqual(['play'])
})

test('the shortcuts end with the component', () => {
  const runs = []
  const element = host('keys-end', (self) => shortcuts(self, { K: () => runs.push('k') }))
  element.remove()
  return new Promise((resolve) => setTimeout(resolve)).then(() => {
    press('k')
    expect(runs).toEqual([])
  })
})

test('a button with keys clicks on its keys, says them in aria-keyshortcuts, and not while disabled', () => {
  let clicks = 0
  let off = null
  host('keys-std-button', (self) => {
    off = initState(self, 'keys.off', false)
    return button({ keys: 'Mod+S', disabled: off, events: { click: () => clicks++ } }, 'Save')
  })
  const control = document
    .querySelector('keys-std-button')
    .shadowRoot.querySelector('imp-button')
    .shadowRoot.querySelector('button')
  expect(control.getAttribute('aria-keyshortcuts')).toEqual(apple ? 'Meta+S' : 'Control+S')
  press('s', mod)
  expect(clicks).toEqual(1)
  off.set(true)
  const event = press('s', mod)
  expect(clicks).toEqual(1)
  expect(event.defaultPrevented).toEqual(false)
})

test('kbd draws each key of a combination as a cap', () => {
  host('keys-kbd', () => kbd({ keys: 'Shift+Mod+Z ArrowLeft' }))
  const text = renderedText(document.querySelector('keys-kbd'))
  expect(text).toEqual(apple ? '⇧⌘Z/←' : 'Ctrl+Shift+Z/←')
})
