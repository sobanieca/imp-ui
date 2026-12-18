# keyboard - shortcuts for a component, keys on a button, and kbd to show them

One listener on the document serves every shortcut of the app. A shortcut belongs to a component
and ends with it. Three parts:

| Part                      | Write                                                            | Does                                                        |
| ------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| `shortcuts` (`imp`)       | `shortcuts(self, { 'Mod+Z': undo, 'Space K': togglePlay })`      | runs a function on a key while the component is in the page |
| `keys` of `button`        | `button({ label: t('Save'), keys: 'Mod+S', events: { click } })` | clicks the button on the key, and sets `aria-keyshortcuts`  |
| `kbd` (`imp/std/display`) | `kbd({ keys: 'Shift+Mod+Z' })`                                   | draws the keys as caps, in the words of the platform        |

```js
import { component, shortcuts } from 'imp'

export const editor = component('my-app-editor', {
  setup: (self) => {
    shortcuts(self, {
      'Space K': () => player.toggle(),
      ArrowLeft: () => seek(-1),
      'Shift+ArrowLeft': () => seek(-10),
      '?': () => helpOpen.set(true),
    })
    return div(...)
  },
})
```

## Keys

- **A combination is modifiers and one key joined by `+`**: `Mod+Z`, `Shift+Mod+Z`, `Alt+ArrowUp`.
  Alternatives are split by a space, as in `aria-keyshortcuts`: `'Space K'`, `'Shift+Mod+Z Mod+Y'`.
- **`Mod` is Command on macOS and iOS and Control elsewhere.** Use it for every shortcut that a
  person knows from a desktop app (undo, save). `Ctrl`, `Meta`, `Alt` and `Shift` are the exact
  keys.
- **The key is the `key` of the keyboard event**: a letter (`Z`, any case), a digit, `ArrowLeft`,
  `Home`, `PageDown`, `Enter`, `Escape`, `Delete`, `F2`... Plus the names `Space`, `Esc`, `Plus`
  (or `+`), `Left`, `Right`, `Up`, `Down`, `Del`.
- **A letter or a digit matches its place too**, so `Mod+Z` works on a Cyrillic or a Greek layout
  and with Alt on a Mac.
- **A sign ignores Shift** (`?`, `+`, `-`, `,`, `.`): it takes Shift on one layout and not on
  another. A letter, a digit and a named key match Shift exactly.

## When a shortcut does not run

- **A focused field keeps its keys.** No shortcut runs while the focus is in a text input, a
  textarea or a `contenteditable`. A slider keeps the arrows, Home, End, PageUp and PageDown.
- **A focused control keeps Space and Enter**: a button, a link, a checkbox, a tab, a menu item.
- **A key that a component handled reaches no shortcut.** A handler that calls `preventDefault()`
  (the arrows of tabs, a menu, a tree) wins.
- **While a modal dialog is open, only the bindings inside it run.** The page under it is inert.
- **A run that returns `false` lets the key go** to the next binding and to the browser. Any other
  run prevents the default of the key.
- **The newest binding runs first**: a component mounted later wins over an older one on the same
  key.
- **A `keys` button does nothing while it is disabled, loading or hidden** (a closed dialog, a
  `hidden` ancestor), and the key goes on. `keys` does not go with `hold`.

## Rules an agent gets wrong

- **Call `shortcuts` in setup**, with the `self` of the component. It ends with the component.
- **A shortcut for a button is the `keys` of that button**, not a `shortcuts` entry that calls the
  same function. Then the disabled state and `aria-keyshortcuts` follow by themselves.
- **Show the keys with `kbd`**, in a help dialog or beside a menu item. Never write `Ctrl` or `⌘` by
  hand: `kbd` picks the words of the platform.
- **Do not take a key that the browser or a screen reader needs** without `Mod`: Tab, F6, F5,
  Alt+Arrow (back and forward).

Related: imp skill accessibility | imp skill std/button | imp skill std/kbd | imp skill components
