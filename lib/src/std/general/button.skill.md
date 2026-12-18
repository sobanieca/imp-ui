# button - the standard button, rendered as a real `<button>`

```js
import { button } from 'imp/std'

button({ variant: 'primary', events: { click: save } }, 'Save changes')
```

The call shape is `button(props?, ...children)`. When a props object is present, it must be the
**first** argument. Everything after it is content.

| Prop            | Values                                                    | Default     | Notes                                                     |
| --------------- | --------------------------------------------------------- | ----------- | --------------------------------------------------------- |
| `variant`       | `'default'`, `'primary'`, `'ghost'`, `'danger'`, `'link'` | `'default'` | Visual weight and intent                                  |
| `size`          | `'sm'`, `'md'`, `'lg'`                                    | `'md'`      | Padding and type size                                     |
| `disabled`      | boolean, or a state holding one - **live**                | `false`     | Blocks interaction                                        |
| `loading`       | boolean, or a state holding one - **live**                | `false`     | Shows the loader, disables the button, sets `aria-busy`   |
| `block`         | boolean                                                   | `false`     | Fills the width of its container                          |
| `square`        | boolean                                                   | `false`     | Equal padding on both axes - for an icon-only control     |
| `label`         | string, or a state holding one - **live**                 | -           | `aria-label` on the button - names an icon-only one       |
| `pressed`       | boolean, or a state holding one - **live**                | -           | Makes it a toggle button - `aria-pressed`, flips on click |
| `expanded`      | boolean, or a state holding one - **live**                | -           | Paints `aria-expanded` - for a button that opens a panel  |
| `haspopup`      | `'menu'`, `'listbox'`                                     | -           | Paints `aria-haspopup`                                    |
| `popoverTarget` | an element with a `popover` attribute                     | -           | The button invokes that popover, as `popovertarget` does  |
| `popoverAction` | `'toggle'`, `'show'`, `'hide'`                            | `'toggle'`  | What a click does to `popoverTarget`                      |
| `submit`        | boolean                                                   | -           | Submits the form around it, and spins while it submits    |
| `hold`          | `true` (1500 ms), or a number of milliseconds             | -           | A click fires only after a press held for that time       |
| `keys`          | a keys text, e.g. `'Mod+S'` or `'Space K'`                | -           | Clicks the button on those keys; `aria-keyshortcuts`      |
| `events`        | event map, e.g. `{ click: handler }`                      | -           | Handlers, exactly as on any element                       |

Rules an agent gets wrong:

- **There is no `type` prop.** `submit: true` makes the button submit the `form` around it.
  A `type` prop gives a warning about an unknown prop.
- **A `submit` button needs a form around it.** Without one, imp warns and the click does nothing.
- **`loading` takes a number too.** `loading: api.tracked('save').pending` spins while a tracked
  call is in flight.
- **`loading` also disables the button.** So a request in flight cannot start twice. Do not also
  pass `disabled`.
- **A focused button keeps the focus when it turns disabled or loading.** It takes
  `aria-disabled="true"` and ignores a click until the focus leaves it. Then it takes the native
  `disabled`. So a Save or Clear button that disables itself does not drop the focus to the page.
- **A live prop takes the state itself, not its value.** Write `disabled: saving`, never
  `disabled: saving.get()`. The second form freezes at the value read during mount.
- **The button has no outer margin.** Spacing between buttons belongs to whatever lays them out.
- **The shape and the colours come from the theme, not from the call site.** The corners are
  `radius-item`, so `'radius-item': '999px'` in the theme makes every button a pill and every
  `square` button a circle. There is no prop for a shape, a height or a colour, and no CSS hook. Do
  not wrap the button in a box that paints it, and do not set `--imp-*` properties around it.
- **Never hand-write a button.** A `button` from `imp/html` with your own CSS is a second, different
  button in the app. Use this one, with `variant`, `size` and `square`.
- **An icon next to text needs no wrapper.** Pass the icon and the text as children. The button
  centres them on one line and puts the standard gap between them.
- **An icon in a button takes the size of the button.** Leave `size` off the `icon`: the button
  sets `--imp-icon-size` to `1.25em` of its text, so a `size: 'sm'` square button gets a small icon
  with room around it.
- The accessible name is the content of the button. An icon-only button needs `label`, and
  `imp lint` reports one without it (`imp/icon-button-name`). There is no `aria-label` prop, and imp
  warns that it is unknown.
- **`pressed` makes a toggle button, and the same `<button>` stays.** With `pressed`, a click flips
  the value and paints `aria-pressed`. Pass a **state** to read the value and to drive it from
  outside, as with the `open` state of a dialog. imp writes the flip back to the state. The host
  also fires a `toggle` event with `detail: { pressed }`. A `click` handler in `events` still runs.
  A disabled button does not flip.
- **A read-only `pressed` state, such as a `computed`, is never flipped by a click.** The button
  only shows the state. Set the source state in the `click` handler. Use this for a pick of one in a
  group: `pressed: computed([picked], (id) => id === 'a')`. Give an icon-only toggle a `label`.
- **`hold` guards a destructive action.** The `click` handler runs only after the person holds the
  pointer, `Enter` or `Space` on the button for the whole time. A fill sweeps across the button
  while they hold. A release, a pointer that leaves, or a blur cancels the hold. A plain click does
  nothing. `pressed` and `submit` wait for the hold too. Use it instead of a confirm dialog for a
  quick, sensitive action: `button({ variant: 'danger', hold: true, events: { click: remove } })`.
- **A `hold` button describes itself.** It takes `aria-describedby` with the words of
  `imp.button.hold`, "Press and hold to confirm". Override the words in your translations. Do not
  put the instruction in the label.
- **A `hold` button has a tooltip of its own.** It shows "Press and hold to confirm" on a hover and
  on a keyboard focus. A press that ends before the hold is full shows "Hold longer to confirm"
  for a moment, again on every click of a rage click. The words are `imp.button.hold` and
  `imp.button.holdLonger`. Do not wrap a `hold` button in a `tooltip`.
- **`keys` is the shortcut of the button.** The key clicks it while it is in view and enabled; a
  disabled, loading or hidden button lets the key go on. The keys syntax and the rules of when a
  key reaches a shortcut are in keyboard (imp skill keyboard). Show the keys with `kbd`.
- **`variant: 'link'` is a button that looks like a link.** Use it for an action inside running
  text. For a place that a person can go to, use link (imp skill std/link), which needs an `href`.
- **There is no menu.** A button that opens a menu is menuButton (imp skill std/menuButton). A
  joined row of controls is `flex({ joined: true })`, see flex (imp skill std/flex).
- **`square` is for an icon-only control.** It makes the inline padding match the block padding, so
  the button is as wide as it is tall. Give it a `label` as well.
- **A button squares only the corners that face a neighbour** when it sits in a joined `flex`. It
  reads that from the theme, so the seam needs no prop.
- **`popoverTarget` takes an element, not an id.** An id cannot cross a shadow root, but an element
  can. So a component that composes `button` hands it the panel it renders itself, and the platform
  owns the toggle and the light dismiss.
- **The host forwards the focus.** So a component that composes `button` keeps the returned element
  and calls `.focus()` on it. Never reach into its `shadowRoot`.
- imp warns about an unknown prop at mount. It warns about a `variant` or a `size` outside the list,
  and falls back to the default.

```js
const sending = initState(self, 'contact.sending', false)

button({ variant: 'primary', loading: sending, events: { click: send } }, 'Send')
button({ variant: 'danger', size: 'sm', events: { click: remove } }, 'Delete')
button({ variant: 'danger', hold: 2000, events: { click: removeAccount } }, 'Delete account')
button({ block: true, events: { click: next } }, 'Continue')
button({ variant: 'link', events: { click: showDetails } }, 'What is this?')
button({ variant: 'ghost', size: 'sm' }, icon(luCode), 'Code example')

const showingCode = initState(self, 'panel.code', false)
button({ variant: 'ghost', square: true, label: 'Show code', pressed: showingCode }, icon(luCode))
```

Related: menuButton (imp skill std/menuButton), flex (imp skill std/flex), link (imp skill std/link)
