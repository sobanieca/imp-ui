# start - the dev server, and imp logs to read the browser from the terminal

```
imp start [file.html] [--port 4400] [--env <name>] [--mock | --no-mock] [--no-reload]
          [--host <address>] [--allow-host <name>]
imp start --list [--json]
```

`imp start` serves the directory that holds the entry HTML file. The default entry is `index.html`
in the current directory. The entry answers at `/`. A missing file, or a directory in place of the
file, exits with an error. **Development is buildless.** imp serves a file exactly as you wrote it,
so the code that runs is the source that you typed.

imp resolves the port in this order: `--port`, then `devServerPort` in `imp.json`, then `4400`. See
[config](config.md).

- **The dev server is a local tool.** It listens on `127.0.0.1`. Never deploy it or expose it.
  `--host 0.0.0.0` opens it to the network, for a phone test only. Every device on that network can
  then read the project files.
- **It answers only a loopback host name, a `--host` address or an `--allow-host` name.** Any other
  `Host` gets `403`. With `--host 0.0.0.0`, open a printed URL, not a name such as `mybox.local`.
- **A tunnel needs `--allow-host <name>`** with its public name, without a scheme. Repeat it for each
  name. It does not change the listen address. Everyone who reaches the tunnel can read the files.
- **Every response has `Cache-Control: no-store`.** No browser and no proxy keeps an old module, so a
  reload shows the last edit.
- **Its endpoints answer only its own pages.** `/@imp/events`, `/@imp/log`, `/@imp/mock` and
  `/@imp/review` refuse another origin with `403`. A POST must be `application/json`.
- **A path segment that starts with `.` is `404`**, except `.well-known/`. Do not put a served file
  in a dot folder.

## What imp injects into every served document

imp skips an item that the document already contains. You never reference the library by path.

- **The import map.** `imp` and its subpaths resolve to the served library under `/@imp/`. Every
  alias in `dependencies` resolves to its vendored bundle. See [imports](imports.md).
- **Console and error telemetry.** imp forwards `console.*`, an uncaught error and an unhandled
  rejection to the terminal as a `[BROWSER:*]` line.
- **Network telemetry.** A service worker at root scope reports every request as
  `[HTTP] METHOD url -> status ms`. This covers `fetch`, XHR, images, scripts and navigations. A
  `/@imp/` request passes through. A project file that loads without a problem is in `imp logs`
  only, not in the terminal. When `imp.json` names a `serviceWorker`, imp registers no worker
  of its own. Your worker gets the same telemetry when it calls `startDevMode()`, see
  [service-worker](service-worker.md).
- **The PWA manifest and icons**, generated while the server runs, when `imp.json` has a `pwa`
  block. So the app is installable while you work. The **offline** service worker is build-only, see
  [build](build.md).

## Start modes - `--list`

**Run `imp start --list` to see how to start a project.** It prints one line per environment of
`imp.json`: the command, then the `description`, or the file when there is no description. The first
line is plain `imp start`, which uses the `default` environment or no environment. `--json` prints
the same rows as an array of `{ command, env, file, description }`. `--env` with no name prints the
list and exits with code 1. See [config](config.md).

When `imp.json` declares environments, the banner shows the environment of the session:

```
env -> app | environments: app, app-christmas | imp start --list
```

`none` means no environment. `(IMP_ENV)` after the name means that the shell variable selected it.

## What imp serves

Your **`public/` folder answers at the site root**. So `public/styles.css` is `/styles.css`, exactly
as in the built site. imp serves the rest of the project behind it, so a module source loads as
written. Keep the entry HTML at the project root. imp ignores a `public/index.html` and prints a
warning. See [build](build.md).

**`<file> is not in public/` in the terminal is a bug that you must fix.** imp serves that asset now,
but `imp build` does not copy it. Move the file to `public/`, and load it from the site root.

The same run can answer a request from a `*.mock.js` file instead of the network. `--mock` and
`--no-mock` override the `mocks` block in `imp.json` for one run. When the mocks are on, the server
prints `[INFO] mocks - N file(s) from mocks/ answering requests`. See [mocks](mocks.md).

## `imp logs` - how to read the browser from the terminal

imp keeps a log of the session, one entry per line. `imp logs` prints it. The log holds the browser
console, the errors, the network lines and imp's own status lines. It also holds each loaded project
file, which the terminal leaves out.
Each entry starts with the UTC time at which imp wrote it:
`2026-10-27T13:44:23.300Z [INFO] imp start serving index.html`. The terminal shows no time.
**This is the main debugging surface for an agent.** Drive the app, then search the log. You do not
have to watch a terminal that you cannot see:

```
imp logs | grep '\[BROWSER:error\]'
imp logs | grep '\[HTTP\] POST' | tail -20
imp logs -n 50
imp logs -f
```

`-n <count>` prints the last `<count>` entries. `-f` prints the log, then prints each new entry as
the server writes it, until Ctrl-C. The output is plain text with no header, so it pipes into
`grep`. `imp preview` writes the same log. The command works from any folder of the project. When no
server has run yet, it exits `1`. When the log is in a nested folder, because the server started
there, the message names that folder. Run `imp logs` from it.

imp starts the log again at every `imp start`, so it always holds the current session. The limit is
`maxLogEntries`, and the default is 4000 entries. imp removes the oldest entries above the limit.
The log is the file `dev.log` in `.imp/`, imp's working directory for the project. Put `.imp/` in
`.gitignore`.

## `.imp/reviews/` - what the person who looks at the page said

The same injected client puts a **review widget** on every served page, as the imp mark in the
corner. The person selects an element and writes a comment. imp writes one text file per review to
`.imp/reviews/`. `imp review` lists them. When the person mentions a review, a comment they left or
an element they marked, run `imp review` before you ask which element they mean. See
[review](review.md). The same mark shows the person the last console and network lines of the
session, so what they saw there is also in the log you read. The mark also opens a **Theme editor**
for the theme the app applied. The person picks colours, fonts, a radius and a shadow, or edits any
token as JSON, and copies or downloads a `theme.js`. imp keeps their draft in `localStorage` across
reloads, under `imp.theme-draft.<theme name>`, until they press _reset_ or the theme of that name
changes. See [theming](theming.md).

## Rules an agent gets wrong

- **`imp start` runs for a long time.** Start it in the background, or in another terminal, and read
  the session with `imp logs`. Do not wait for `imp start` to exit.
- **Live reload is included.** Never restart the server after you edit a file. A change under the
  served directory reloads the browser. imp ignores `.git/`, `node_modules/`, `dist/` and `.imp/`.
  `--no-reload` turns the reload off for that run. The server still serves every saved file, and a
  reload made by the user shows the new code.
- **A failed change does not stop the server.** imp logs the error, and the next good save applies.
  Read the error with `imp logs`. Do not restart the server.
- **A declared dependency with no vendored bundle gives a warning only.** The warning points at
  `imp install`. Run that command, see [dependencies](dependencies.md). Do not edit `imp.json` by
  hand.
- **A deep link works in development with no configuration.** A navigation request to a path with no
  extension serves the entry HTML. A missing asset, such as a wrong `.js` path, still returns 404.
  In production the host must rewrite the URL, see [routing](routing.md).
- **`/@imp/*` is reserved.** It holds `/@imp/events` for the reload stream, `/@imp/log` for the
  telemetry sink, `/@imp/review` for the review sink, `/@imp/sw.js` for the dev service worker, and
  the library source. Do not serve an app file from there.
- **The review widget is for development only, and for the local machine only.** `imp start` and
  `imp preview` inject it. `imp build` and the app of `imp test --e2e` never carry it. The server accepts a review only from the
  machine that runs it. Never write a review UI into the app.
- A request for a directory redirects to the URL with a trailing slash, and serves the `index.html`
  inside the directory. imp rejects a path outside the served directory.
