import { defineComponent } from '../shared/define.js'
import { el, span } from '../../api/html.js'
import { defaultMessages, lang, t } from '../../api/i18n.js'
import { isApple, parseKeys } from '../../shortcuts.js'
import { fontFamily, token } from '../shared/css.js'

const NAME = 'kbd'

const KNOWN_PROPS = ['keys']

const SPACE_KEY = 'imp.kbd.space'

const messages = { [SPACE_KEY]: 'Space' }

const ARROWS = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }

const APPLE = { ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' }
const OTHER = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' }
const SHORT = { Escape: 'Esc', PageUp: 'PgUp', PageDown: 'PgDn', Delete: 'Del' }

// The caps of one combination, in the order and the words of the platform.
const capsOf = (combo) => {
  const words = isApple() ? APPLE : OTHER
  const order = isApple() ? ['ctrl', 'alt', 'shift', 'meta'] : ['ctrl', 'meta', 'alt', 'shift']
  const key =
    combo.key === ' '
      ? t(SPACE_KEY)
      : (ARROWS[combo.key]
        ?? SHORT[combo.key]
        ?? (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key))
  return [...order.filter((m) => combo[m]).map((m) => words[m]), key]
}

const styles = () => `
  .keys {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: ${token('space-1')};
    ${fontFamily()}
    font-size: ${token('font-size-sm')};
    color: ${token('color-secondary')};
  }

  .combo {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .cap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-inline-size: 1.6em;
    padding: 0.1em 0.4em;
    border: ${token('border-width')} solid ${token('color-border')};
    border-block-end-width: calc(${token('border-width')} * 2);
    border-radius: ${token('radius-item')};
    background-color: ${token('color-surface')};
    color: ${token('color-text')};
    font-family: ${token('font-family-mono')};
    font-size: 0.9em;
    line-height: 1.4;
    white-space: nowrap;
  }

  @media (forced-colors: active) {
    .cap {
      border-color: CanvasText;
    }
  }
`

const definition = {
  styles,
  props: KNOWN_PROPS,
  setup: (self, props) => {
    const combos = parseKeys(props.keys)
    return lang.view(() =>
      span(
        { class: 'keys' },
        combos.flatMap((combo, i) => [
          i > 0 ? span({ 'aria-hidden': 'true' }, '/') : null,
          el(
            'kbd',
            { class: 'combo' },
            capsOf(combo).flatMap((cap, j) => [
              j > 0 && !isApple() ? '+' : null,
              el('kbd', { class: 'cap' }, cap),
            ]),
          ),
        ]),
      ),
    )
  },
}

export const kbd = (...args) =>
  defineComponent(
    NAME,
    () => definition,
    () => defaultMessages(messages),
  )(...args)
