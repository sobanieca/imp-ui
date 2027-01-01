# Changelog

Each release, the newest first. `imp update` prints the entries between the old version and the new
one. `imp changelog <version>` prints the entries after a version. An entry that starts with
**Breaking** needs a change in an app that uses the named part.

## Unreleased

- `imp update` prints the changes between the old version and the new one, the breaking ones counted
  first. `imp changelog [version]` prints the changes after a version, or all of them.

## 0.1.27

- **Breaking:** `imp test` fails a file that registers no test. Before, it passed with `0 passed`.
  Delete the file, or add a test to it.
- `imp test` runs a test file whose code starts a Web Worker, and the worker answers in a unit test.
  Before, imp could run the code of the worker in place of the test and report `0 passed`.

## 0.1.26

- `imp lint` starts the dead code checks from the service worker too, so a module that only the
  service worker imports is no longer reported.

## 0.1.25

- **Breaking:** `imp build` stops on `new URL('./file.png', import.meta.url)` of a file beside a
  module, because the build does not ship that file. Move the file to `public/`, and load it with
  `url('/file.png')` from `imp/router`. `imp start` warns when it serves such a file.
- `openSocket` in `imp/socket` is a WebSocket client that connects again after a drop.
- A `*.mock.js` file can answer a WebSocket, with an entry `{ route, socket }`.
- Every download of imp tries again after a dropped connection, a 429 or a 5xx.

## 0.1.24

- New versions of the bundler and the parser. Some built chunks are smaller.

## 0.1.23

- Every response of the dev server has `Cache-Control: no-store`, so a proxy in front of a tunnel
  keeps no old module.

## 0.1.22

- The terminal of `imp start` and `imp preview` leaves out the project files that load. `imp logs`
  still shows every request.

## 0.1.21

- A binary for Android on arm64, so imp runs in Termux.
- imp no longer stops a long clip while it encodes.

## 0.1.20

- **Breaking:** `imp lint` checks the props of every component call, with the rule
  `imp/component-props`. It reports an unknown prop, an unknown nested key and a literal of the wrong
  type, so a project that passed can fail. Fix each call that it reports.
- `component()` takes a `props` shape, and imp checks each call of the component against it.

## 0.1.19

- `imp test` uses the installed Chrome, Chromium or Edge first. It downloads a pinned Chrome only
  where none is installed.

## 0.1.18

- **Breaking:** 57 icons of `imp/icons` have a new name, because Lucide renamed them. `imp lint`
  reports each old name with `imp/unknown-export`. Patterns: `*Alert` and `*Warning` are
  `*ExclamationPoint`, and `*ArrowOut<Direction>` is `*Arrow<Direction>Exit`. Examples:
  `luTrash2` is `luTrash`, `luBold` is `luLetterB`, `luBuilding2` is `luBuildingComplex`, `luLink2`
  is `luLinkHorizontal`, `luUnlink2` is `luLinkHorizontalBroken`, `luMusic3` is `luHalfNote`. The
  icons also changed in shape: check the ones you use.
- `shortcuts(self, map)` in `imp` binds keys to functions, the `keys` prop of `button` clicks it on
  its keys, and `kbd` in `imp/std/display` draws keys.
- The test browser has WebGL on a machine with no GPU.

## 0.1.17

- **Breaking:** `imp build` stops when a module that a Web Worker reaches imports a bare specifier,
  such as `imp` or a dependency alias. Import only relative modules in the code of a worker, and talk
  to the page with `postMessage`.
- `imp build` bundles `new Worker(new URL('./work.js', import.meta.url), { type: 'module' })`, and
  the same call of `SharedWorker`, as an entry of its own.

## 0.1.16

- **Breaking:** `textField`: the type `'password'` and the prop `secret` are removed. Write
  `type: 'secret'` in place of both. It masks the value, has a reveal button (`reveal: false` leaves
  it out), and keeps the value out of the form state.
- `textField`: `copy: true` joins a copy button to the control.

## 0.1.15

- The list of `comboBox` closes on a press outside it, also on a phone.

## 0.1.14

- The bell of `notifications` turns red while the list holds an error, and yellow while it holds a
  warning.

## 0.1.13

- The build manual describes the deep-link fallback for Cloudflare. No change in an app.

## 0.1.12

- No change in an app.

## 0.1.11

- `shell`: on a phone the footer is at the foot of the drawer, and a click on one of its links closes
  the drawer.

## 0.1.10

- `imp clip` warns when the bitrate of an MP4 clip is too low for a sharp picture.

## 0.1.9

- **Breaking:** the block `test.video` of `imp.json` is removed. Record specs with
  `imp test --e2e --video <dir>`. The video is an MP4; add `--video-format gif` for a GIF.
- `imp clip` records `*.clip.js` files as videos of the app. The `clip` block of `imp.json` sets the
  folder and the format.
- `imp test --env <name>` serves the app of a spec with an environment.

## 0.1.8

- `imp start --list` prints each environment. An entry of `environments` can be an object with `file`
  and `description`.

## 0.1.7

- **Breaking:** `shell`: the prop `tenant` is now `tenantSelector`.
- `shell`: `tenantSelector`, `navbarExtras` and `sidebarExtras` take `{ content, when }`, and show
  only while the state in `when` is truthy.
- `themeSelect` and `langSelect`: `compact` shows only the icon on the trigger.

## 0.1.6

- **Breaking:** `interval`: the option `whenVisible` is removed. Pass a period per presence level in
  place of the number: `interval(self, { active: 15_000 }, run)` does not run while the user is idle
  or the page is hidden. Add `idle` and `hidden` periods to run there too.
- `interval`: the option `when` takes a state, and the poll runs only while it is truthy.
- `usePresence(self)` in `imp` tells whether the user is active, idle or hidden.
- `imp skill --init` replaces skill files that exist, and `imp update` refreshes the generated ones.

## 0.1.5

- The install script installs to `~/.imp/bin`, without sudo.
- `imp lint` reports an element with a class of the component inside a standard component.

## 0.1.4

- **Breaking:** `shell`: the prop `extras` is now `navbarExtras`, and `sidebar.extras` is now the prop
  `sidebarExtras`. On a phone `navbarExtras` stay in the top bar.
- **Breaking:** `orgSelect` is now `tenantSelect`. Its prop `orgs` is `tenants`, the detail of
  `select` is `{ id, tenant }`, and its messages are `imp.tenant.*` in place of `imp.org.*`. Pass it
  to the prop `tenant` of `shell`.
- `shell`: the theme token `background-content` paints the content column.

## 0.1.3

- `button`: `hold` fires the click only after a held press. An item of `menuButton` takes it too.

## 0.1.2

- `chart`: a stacked chart leaves a series with the value 0 out of the readout.

## 0.1.1

- The Linux binaries are static, so they start on a distribution with an older glibc.
- `imp test --unit` uses one browser per job, with a new page per file.
