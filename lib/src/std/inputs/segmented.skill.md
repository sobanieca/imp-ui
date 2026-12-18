# segmented - a choice drawn as a joined row of buttons, one value or many

```js
import { segmented, submitForm } from 'imp/std/inputs'
import { button } from 'imp/std'

segmented({ field: 'view', label: 'View', options: ['List', 'Board', 'Calendar'] })
segmented({ field: 'formats', label: 'Format', multiple: true, options: FORMATS })
```

The call shape is `segmented(props?)`. The choices are the `options` prop, never children.

| Prop        | Values                                     | Notes                                       |
| ----------- | ------------------------------------------ | ------------------------------------------- |
| `field`     | dot path, e.g. `'user.email'`              | Binds to that path of the surrounding form  |
| `value`     | a state, or a plain value                  | Standalone use, when there is no form       |
| `label`     | string, or a state holding one             | The `<legend>` of the group                 |
| `ariaLabel` | string                                     | Names it when there is no visible label     |
| `help`      | string, or a state holding one             | Hint under the row                          |
| `required`  | boolean                                    | Marks it and validates that a choice exists |
| `disabled`  | boolean, or a state holding one - **live** | Blocks every segment                        |

| Prop       | Values                                           | Default | Notes                                   |
| ---------- | ------------------------------------------------ | ------- | --------------------------------------- |
| `options`  | strings, or `{ value, label, icon?, disabled? }` | -       | `icon`: from `imp/icons`, or a DOM node |
| `multiple` | boolean                                          | `false` | The value becomes an array              |
| `size`     | `'sm'`, `'md'`, `'lg'`                           | `'md'`  | The same heights as `button`            |
| `block`    | boolean                                          | `false` | The segments share the full inline size |
| `validate` | `(value) => message \| null`                     | -       | `validateAsync` is the promise form     |

| Mode       | Value                        | Semantics                                                    |
| ---------- | ---------------------------- | ------------------------------------------------------------ |
| single     | the option `value`, a string | `radiogroup` of `radio` buttons, one tab stop                |
| `multiple` | an array, in option order    | a group of toggle buttons with `aria-pressed`, all tab stops |

Rules an agent gets wrong:

- **`field` and `value` are alternatives.** Inside a form, use `field`. With both, imp warns and
  `field` wins. A `field` with no form around it is an error.
- **`segmented` is one component for both modes.** There is no `toggleGroup`. Pass `multiple: true`.
- **In `multiple` mode the value is always an array.** Seed it with `[]` in `initialValues`.
  `required` fails on an empty array.
- **In single mode a second click does not clear the choice.** That is how a radio works.
- **An option with `icon` shows the icon only.** Its `label` is still necessary. It becomes the
  accessible name and the native tooltip. Do not wrap the control in `tooltip`.
- **`icon` is an export of `imp/icons`, or a DOM node such as an `<svg>` or a `<canvas>`.** imp draws
  an export at `1.25em`. A node keeps its own size, and the segment grows to fit it. Give each
  option its own node: one node cannot sit in two segments.
- **The arrow keys move the focus and select in single mode.** Left and Right mirror under
  `dir="rtl"`. In `multiple` mode, Tab moves between the segments, and Space or Enter toggles one.
- **The field gets the option value as you wrote it.** `{ value: 4 }` writes the number `4`, and
  `{ value: null, label: 'No team' }` writes `null`. Do not convert the value in `onSubmit`. imp
  matches the field to an option by its text, so a form value of `'4'` still selects `{ value: 4 }`.
- **Every option is visible at the same time.** Above five options, use `select` or `comboBox`.
- **A row that is wider than its container wraps.** The segments that do not fit go to a second
  line. A segment does not shrink, and the row does not scroll.
- **Pass the state itself to `disabled`, not `disabled.get()`.**
- **The choices go in `options`, not in the children.** imp warns about a child.
- imp warns about an unknown prop. It warns about a `size` outside the list and uses `'md'`.

```js
import { luLetterB, luItalic } from 'imp/icons'

form(
  { initialValues: { view: 'List', formats: [] }, onSubmit: save },
  segmented({ field: 'view', label: 'View', options: ['List', 'Board', 'Calendar'] }),
  segmented({
    field: 'formats',
    label: 'Format',
    multiple: true,
    options: [
      { value: 'bold', label: 'Bold', icon: luLetterB },
      { value: 'italic', label: 'Italic', icon: luItalic },
    ],
  }),
  button({ variant: 'primary', events: { click: submitForm } }, 'Save'),
)
```

Related: imp skill std/form - the state that `field` writes to; imp skill std/radioGroup - the same
choice as a list of radios; imp skill std/flex - a joined row of actions, not a value.
