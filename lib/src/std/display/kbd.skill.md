# kbd - the keys of a shortcut drawn as keycaps, in the words of the platform

```js
import { kbd } from 'imp/std/display'

kbd({ keys: 'Mod+Z' }) // Ctrl+Z, or ⌘Z on a Mac
kbd({ keys: 'Shift+Mod+Z Mod+Y' }) // two alternatives, split by a slash
```

| Prop   | Values                                                      | Default | Notes                             |
| ------ | ----------------------------------------------------------- | ------- | --------------------------------- |
| `keys` | a keys text, as `shortcuts` and the `keys` of a button take | -       | Required; the same syntax as them |

Rules an agent gets wrong:

- **Pass the same keys text that binds the shortcut.** `Mod` becomes Ctrl or ⌘ by itself. Never
  write `Ctrl` or `⌘` in the text of a help list.
- **The arrows are drawn as arrows** (`←`), `Space` in the words of the language
  (`imp.kbd.space`), `Escape` as `Esc`.
- It renders real `kbd` elements: a combination is a `kbd` of one `kbd` per key, as HTML defines.
- The keys syntax is in keyboard (imp skill keyboard).

Related: keyboard (imp skill keyboard), button (imp skill std/button)
