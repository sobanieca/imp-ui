# components - custom elements with a setup lifecycle

`component(name, definition)` comes from `imp`. It returns a factory that you call like an element
factory from [rendering](rendering.md). Each component is a real custom element. It renders into its
**own shadow root**, and its logic runs after the browser connects it to the document.

```js
import { component } from 'imp'
import { div, span } from 'imp/html'
import { useState } from 'imp/state'

export const profile = component('my-app-profile', {
  setup: (self) => {
    const user = useState(self, 'myapp.user')
    return div(span(user.text((u) => u.name)))
  },
})

div(header(), profile(), footer()) // used like any factory
```

**The name is the HTML tag.** It is lowercase and holds at least one dash, such as `my-app-profile`.
The `imp/component-name` lint rule enforces this, and a bad name throws at runtime. The default
display of the host is `display: contents`. To make the host a box, set `:host { display: block }`
in `styles`.

## The definition object

| Key                           | Returns | Runs                                                                                 |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------ |
| `loading(...args)`            | DOM     | before mount, while an async `setup` runs, and on remount. It gets no `self`.        |
| `setup(self, ...args)`        | DOM     | on connect, a parent before its children, before imp places the DOM. Can be `async`. |
| `error(self, error, ...args)` | DOM     | when `setup` or a descendant fails. Makes the component an error boundary.           |
| `onMount(self, ...args)`      | nothing | after imp places the DOM and the browser lays it out. Focus, measure, scroll here.   |
| `onRemove(self, ...args)`     | nothing | on removal, before imp empties the shadow root. Can be `async`.                      |
| `styles`                      | -       | a CSS string. imp compiles it once per component, scoped to the shadow root.         |
| `props`                       | -       | the shape of the props object: imp and `imp lint` check each call against it.        |

A key that returns DOM is a noun. A key named `on*` is an effect, and imp discards its return value.
`...args` are the arguments of the factory call, without a change. So `profile({ id: 42 })` gives
`setup(self, { id: 42 })`. Only `setup` is required.

## `props` - the shape of the props

```js
const SIZES = ['sm', 'md', 'lg']

export const card = component('my-app-card', {
  props: {
    title: '',
    count: 0,
    open: true,
    onOpen: () => {},
    size: SIZES,
    items: [{ id: null, label: '' }],
    link: { href: '', label: '' },
    content: null,
  },
  setup: (self, { title } = {}) => div(title),
})
```

| Value      | Means                      | Value          | Means                             |
| ---------- | -------------------------- | -------------- | --------------------------------- |
| `''`       | string                     | `['a', 'b']`   | one of these (2+ strings/numbers) |
| `0`        | number                     | `[]`           | any array                         |
| `true`     | boolean (`false` is equal) | `[shape]`      | array of items of that shape      |
| `() => {}` | function                   | `{ k: shape }` | object with these keys only       |
| `null`     | anything, not checked      |                |                                   |

- imp warns in development about an unknown prop or a value of the wrong type. `imp build` removes
  the checks. `imp lint` reports the same mistakes in every file that calls the component, as
  `imp/component-props`.
- Every prop is optional. `undefined`, `null` and a state always pass. An object shape checks only a
  plain object, so DOM or `false` passes.
- A value of more than one type is `null`. The shape gives no defaults.
- Write `props` as literals, or constants of literals (`size: SIZES`), so `imp lint` can read it.
- `setup` receives the call arguments unchanged.

## self

`self` is what a component knows about itself during one mount. imp creates a new one per mount and
passes it first to `setup`, `error`, `onMount` and `onRemove`. Name the parameter `self`.

| Member                  | Use                                                                       |
| ----------------------- | ------------------------------------------------------------------------- |
| `self.host`             | the custom element. Its shadow root is `self.host.shadowRoot`.            |
| `self.abortSignal`      | aborted when the mount ends. A move keeps it. Hand it to `fetch`.         |
| any property you assign | reaches `onMount`, `error` and `onRemove`. Store a node, a timer, a stop. |

`self` is also the key that resolves a resource through the DOM. `initState(self, name, value)` and
`useState(self, name)` from `imp/state`, and `initHttpClient(self, name, options)` and
`useHttpClient(self, name)` from `imp/http`, all take `self` first, see [state](state.md) and
[http](http.md). Every resolution works at any point in `setup`, before or after any number of
`await` calls. `useState(self, name)` returns the same handle for the same name during one mount. In
`onRemove` it returns the handle that `setup` resolved. A name that `setup` never resolved throws
there.

## Lifecycle

1. **Call.** The factory creates the host element, which holds the `loading` content. Nothing else
   runs.
2. **Mount.** On insertion into the document, `setup` runs. Its output replaces the loading content.
   `onMount` runs on the next frame.
3. **Unmount.** On removal, imp releases every state binding, runs `onRemove`, aborts
   `self.abortSignal`, and empties the shadow root.
4. **Remount.** A later insertion renders `loading` again and starts a new cycle with a new `self`.

**A move is not an unmount.** A removal and an insertion in the **same synchronous task** is a move.
`setup` does **not** run again, and the DOM, `self` and `self.abortSignal` survive. imp resolves
again only what came through the DOM, which is the `useState` handles and the `useHttpClient`
handles. It resolves them against the new ancestors. An insertion in a later task is a real remount.
This is also how you force a remount.

## Rules an agent gets wrong

- **The DOM of `setup` is not in the shadow root while `setup` runs.** imp inserts it after `setup`
  returns, and after the promise resolves for an async `setup`. A query on `self.host.shadowRoot`
  there finds the loading content, which is the `imp/no-root-query-in-setup` lint error. Keep the
  node in a variable, or store it on `self` and use it in `onMount`.
- **`onMount` is a definition key, not a call.** To reach a node that `setup` made after a fetch,
  write `self.field = input(...)` in `setup` and `self.field.focus()` in `onMount`. A throw in
  `onMount` is a mount failure. `onMount` does not run after `error`.
- **`loading` with a synchronous `setup` is never visible**, and imp warns. The lint rule is
  `imp/loading-with-async-setup`. Use it with an async `setup`, or with a `setup` that returns a
  promise, or remove it. A `loading` that returns `null` for the given arguments renders nothing,
  and imp does not warn.
- **`loading` cannot bind state.** imp builds it before the component mounts, and it gets no `self`.
  So `state.text()`, `state.view()`, `state.each()` and a state-bound prop render empty inside it,
  and never update. A handle that you pass in as a factory argument does not throw, so imp warns
  once and names the component. Pass a plain value, and keep the bindings in `setup`. The lint rule
  is `imp/no-self-in-loading`.
- **Pass `self` to `watch`.** `theme.watch(self, paint)` stops when the mount ends. A bare
  `theme.watch(paint)` in a component registers no cleanup and keeps running after the unmount,
  which the `imp/watch-with-self` lint rule reports. `text`, `view`, `each` and a bound prop need
  nothing. imp releases them with the DOM.
- **Resolve in `setup`, reach again in `onRemove`.** `useState(self, name)` in `onRemove` returns
  the handle that `setup` resolved, so a component withdraws what it contributed with
  `onRemove: (self) => useState(self, 'myapp.nav').set(null)`. A name that `setup` never resolved
  throws there, because the host has left the page. The lint rule is `imp/on-remove-through-self`.
- **A resolution after the component left the page throws.** An async `setup` that awaits past an
  unmount cannot call `useState` or `useHttpClient` after the `await`. An `await` of an http call of
  the component needs no check: an unmount aborts the call, so the code after it never runs. After
  any other `await`, check `self.abortSignal.aborted` and return. The lint rule is
  `imp/abort-check-after-await`.
- **A timer is `interval` or `delay` from `imp`**, never `setInterval` or `setTimeout`. See
  _Timers, polling and background work_ below.
- **Never store a per-mount resource at module scope.** Use `self`. Every mount then gets its own
  resource. The lint rule is `imp/no-self-at-module-scope`.
- **The internals of a component are private.** `document.querySelector` and a page CSS rule stop at
  the boundary. To hold a live handle on something that a child shows, build the node in the parent
  and pass it in.
- **Your `styles` do not reach a node you pass to another component.** The component appends it into
  its own shadow root, and a layout such as `stack` or `flex` is a component too. So
  `stack({}, div({ class: 'usage' }))` renders the div without your `.usage` rule. In development,
  imp logs a warning that names your component, the rule and the component that holds the element.
  `imp build` drops the check. `imp lint` reports the plain case, a classed element written as a
  child or a prop of a standard component, as `imp/styles-boundary`. Give the box its own component, use a standard component such as
  `card` or `text`, or set an inline `style`. `div({ class: 'usage' }, stack(...))` is fine, because
  the div stays in your tree.
- **`host.focus()` works from outside.** The host of a component forwards the focus to the first
  focusable element that it renders. Keep the return value of the factory and focus that value.
  Never reach into the `shadowRoot` of another component to focus its control.
- Inside a handler, `event.target.getRootNode().host` replaces `closest('my-app-card')` in shadow
  DOM.
- **A strict content model needs one component.** `<table>` and `<select>` are examples. Render the
  whole structure in one component. A host tag between `<table>` and `<tr>` breaks the content
  model.
- **`label[for]` and an ARIA id reference cannot cross a shadow root.** A control, its label and its
  form belong in one component. A form control inside a component does not join a `<form>` outside
  it.
- When you define the same name twice, imp warns and keeps the first definition.

## Timers, polling and background work

All three come from `imp` and take the `self` of the component that owns the work:

| Call                                   | Does                                                 | Returns         |
| -------------------------------------- | ---------------------------------------------------- | --------------- |
| `interval(self, every, run, options?)` | runs `run` every `every` ms, until the mount ends    | `stop`          |
| `delay(self, ms, run)`                 | runs `run` once after `ms`, unless it unmounts       | `stop`          |
| `usePresence(self, { idleAfter? })`    | follows the user: `'active'`, `'idle'` or `'hidden'` | read-only state |

`every` is a number of ms, or an object with a period in ms per presence level:

| `every`                                              | Runs                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------- |
| `15_000`                                             | every 15 s, always                                              |
| `{ active: 15_000 }`                                 | every 15 s while active; no run while idle or hidden            |
| `{ active: 15_000, idle: 120_000 }`                  | every 15 s while active, every 2 min while idle; hidden: no run |
| `{ active: 15_000, idle: 120_000, hidden: 600_000 }` | a period at each level                                          |

| Option      | Value                 | Means                                                                  |
| ----------- | --------------------- | ---------------------------------------------------------------------- |
| `idleAfter` | ms, default `300_000` | how long without input makes the user idle. Needs `every` as an object |
| `when`      | a state               | runs only while the state is truthy                                    |

```js
import { component, interval } from 'imp'

export const liveCheck = component('my-app-live-check', {
  setup: async (self, id) => {
    const api = useHttpClient(self, 'myapp.api')
    const check = initState(self, 'myapp.check', await api.get(`/checks/${id}`))
    interval(self, { active: 15_000, idle: 120_000 }, async () =>
      check.set(await api.get(`/checks/${id}`)),
    )
    return checkView(check)
  },
})
```

- **The mount owns the timer.** It stops when the component unmounts. Write no `onRemove` for it,
  and keep no timer id on `self`.
- **A poll takes periods per level.** A level with no period does not run. `active` is required.
  When the user comes back and the `active` period has passed, `run` runs at once.
- **Do not set a short `idleAfter`.** People read a page without input. An idle user sees older data
  until the next input. Keep the default of five minutes unless the data is costly.
- **Gate a poll on the state of the app with `when`**, such as `when: session`. Do not return early
  from `run` for that.
- **An async `run` never overlaps itself.** imp skips a tick while the last run still waits, so a
  slow request does not queue polls. `run` can be `async`, and it should await its request.
- **A throw does not stop it.** imp logs the error and the next tick runs. A call that the unmount
  aborted is not logged. Use `silent: true` on an [http](http.md) call that must not reach a toast.
- **Call the returned `stop` to end the work early**, for example when a check closes.
- **A wait inside an async function** is `await new Promise((resolve) => delay(self, ms, resolve))`.
  An unmount cancels it, so the code after it never runs on a component that left the page.
- **`imp lint` reports a `setInterval` or `setTimeout` in a component**, see the
  `imp/no-raw-timer` rule of [lint](lint.md).
- **Work that runs for the whole app** - a poll of new notifications, a session keep-alive - is a
  component that renders nothing, mounted once next to the router:

```js
const watcher = component('my-app-watcher', {
  setup: (self) => {
    const api = useHttpClient(self, 'myapp.api')
    const session = useState(self, 'myapp.session')
    interval(
      self,
      { active: 15_000, idle: 300_000 },
      async () => {
        for (const item of await api.get('/news', { silent: true })) notify({ title: item.title })
      },
      { when: session },
    )
    return null
  },
})

shell({ map: app }, toast(), watcher(), router({ map: app, screens }))
```

Mount it under the component that initialized the states and the client it uses, so `useState`
and `useHttpClient` find them. Never start a timer at module scope: nothing would stop it, and it
could not reach a state.

### usePresence

`usePresence(self, { idleAfter })` returns a read-only [state](state.md) for work that is not a
poll, such as a sign-out warning or a live connection:

```js
import { component, usePresence } from 'imp'

const sessionGuard = component('my-app-session-guard', {
  setup: (self) => {
    const presence = usePresence(self, { idleAfter: 15 * 60_000 })
    presence.watch(self, (level) => {
      if (level === 'idle') openSignOutWarning()
    })
    return null
  },
})
```

- **`'hidden'`** - the tab is hidden. **`'idle'`** - the tab shows, with no input for `idleAfter`
  ms. **`'active'`** - all other cases. `idleAfter` defaults to `300_000`.
- **Input is a pointer, a key, a wheel or a touch on the page.** A tab that shows again counts as
  input. A window that loses the focus is not idle at once. It counts down as usual.
- **The state ends with the mount.** It has `get`, `watch`, `text` and `view`, and no `set`.
- **Activity in one tab does not count for another tab.**
- **For a poll, use the options of `interval`**, not a `watch` that starts and stops timers.

## Styles, errors, loading

```js
const userCard = component('my-app-user-card', {
  styles: `.card { display: flex; gap: 8px; border: 1px solid var(--imp-color-border, #cbd5e1) }`,
  loading: () => div({ class: 'skeleton' }, 'loading...'),
  setup: async (self, { id }) => {
    const user = await useHttpClient(self, 'myapp.api').get(`/users/${id}`)
    self.field = input({ value: user.name })
    return div({ class: 'card' }, self.field)
  },
  onMount: (self) => self.field.focus(),
  onRemove: (self) => useState(self, 'myapp.nav').set(null),
  error: (self, error) => div({ class: 'error' }, error.message),
})
```

- CSS is isolated in both directions. The `--imp-*` custom properties of [theming](theming.md)
  inherit **into** the component. A page rule can style the host tag and win against `:host`. To
  share CSS, compose plain strings.
- **`styles` lays out your own markup. It never skins a control.** Buttons, links, inputs and
  dialogs are standard components, themed by the theme alone. Do not re-create one with an
  `imp/html` element and CSS, and do not set an `--imp-*` property to restyle one. See
  [custom-components](custom-components.md).
- An async `setup` shows the loading content until it settles. imp discards a result that arrives
  after unmount. A rejection goes to the nearest boundary. An `HttpError` from an [http](http.md)
  client arrives there like any other error.
- `error` catches a **mount failure** in the component and in its subtree. This includes a failed
  lazy load and a throw in `onMount`. It renders in place of the children, and it handles **one
  error per mounted period**. It gets the same `self`, so it can bind a state or keep
  `self.abortSignal` for a retry. It does not catch an error in an event handler or in a state
  subscriber.
- imp releases a binding automatically on unmount. This covers `text`, `view`, `each`, a bound prop
  and a `watch(self, fn)`. Use `onRemove` for what imp cannot see: a socket, a document-level
  listener, a third-party widget. A timer is `interval` or `delay`, which clean up themselves. `onRemove` can be `async`. A remount aborts `self.abortSignal` while an async `onRemove`
  still runs, so check `self.abortSignal.aborted` before you touch a shared resource there.

## Every component ships a skill file

Put `counter.skill.md` next to `counter.js`. It gives the import, the call shape, a prop table, the
events and the mistakes that the component invites. The first line is the summary, so start it with
the component name. Read one with `imp skill ./components/counter.js`. `imp build counter.js` copies
the file to `imp-skill.md` beside the bundle. imp puts no skill text into a bundle, see
[build](build.md). Read [skill](skill.md) to learn how to write one. Write a sidecar for every
component that you build. Give the component a `*.preview.js` sibling as well, so a person can look
at it. The preview page shows the sidecar as its Skill tab, and it shows the `imp skill` command of
the component. See [preview](preview.md). The rules that make the component fit next to a standard
one, for the theme, the direction, the wording and accessibility, are in
[custom-components](custom-components.md).
