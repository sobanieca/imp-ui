# Keyboard shortcuts: one document listener, owned by components

## Context

An app that a person uses for hours (an editor, a board, a mail client) needs shortcuts: undo,
play, step a frame, open help. Each app wrote its own `keydown` listener on the document, and each
got the same things wrong: a shortcut fired while the person typed in a field, Space played the
video instead of pressing the focused button, a shortcut of the page ran under an open modal
dialog, `Mod` meant Control on a Mac, a letter shortcut died on a Cyrillic layout, and the listener
outlived the screen that added it. The button that does the same action as the shortcut did not say
so to assistive technology (`aria-keyshortcuts`) and kept running its action while disabled.

## Decision

- **`shortcuts(self, map)` in `imp`** binds keys to functions for the life of a component, through
  the same cleanup as `delay` and `interval`.
- **A `keys` prop on the standard `button`** binds keys that click the button. It sets
  `aria-keyshortcuts`, and a disabled, loading or hidden button lets the key go on.
- **One `keydown` listener on the document** serves both. The newest binding runs first. A key
  never reaches a binding when the focused element takes it (a text field; the arrows of a slider;
  Space and Enter of a button, a link or a widget role), when a handler already called
  `preventDefault()`, or, while a modal dialog is open, when the binding is outside that dialog. A
  run that returns `false` passes the key on.
- **One keys syntax**: `Mod+Z`, alternatives split by spaces as in `aria-keyshortcuts`. `Mod` is
  Command on Apple platforms and Control elsewhere. A letter or a digit also matches its physical
  key (`event.code`) when the character is not ASCII. A sign ignores Shift.
- **`kbd` in `imp/std/display`** draws a keys text as keycaps in the words of the platform, so a
  help list never hardcodes `Ctrl` or `⌘`.

## Consequences

- An app writes no `keydown` listener for a shortcut, and a component with arrow keys keeps them by
  calling `preventDefault()`, as the standard ones do.
- One listener for any number of bindings: a key press walks the bindings from the newest, at most
  a few dozen in an app.
- Shortcuts are not a registry that lists itself: the help of an app is its own list, drawn with
  `kbd` from the same keys texts.
