# build - the production build, and the PWA output

```
imp build [file.html|file.js] [--output dist] [--env <name>]
```

`imp build` writes plain static files that you upload to any host or CDN. The default output
directory is `dist/`, and imp **replaces it on every run**. The server needs no imp runtime, no
import map and no installation. The build resolves imports exactly as `imp start` does, and it works
offline. So what you tested is what you ship.

imp refuses an output folder that is the project, contains it, is or holds `public/`, holds a source
file, or holds files without the `.imp-output` marker of an earlier build. A new or empty folder is
accepted.

**The entry decides everything.** An HTML entry is a finished app. A JS entry is a module that other
developers program against. There is no configuration switch for this.

**imp drops unused code, and its own code as well.** An app carries only the subjects that it
imports, and only the standard components that it renders. An import of `button` does not pull in
`link`, or the router behind it. There is nothing to configure. Do not split an import by hand to
help the build.

## HTML entry - an app

- imp bundles and minifies every `<script type="module" src="...">` to
  **`chunks/<name>-<hash>.js`**, and points the `src` of the built page at it. The HTML keeps its
  name. imp writes an inline module script to `chunks/inline-<n>-<hash>.js`, and the environment
  values to `chunks/env-<hash>.js`. imp writes no inline script. A classic inline `<script>` that
  you write stays, and a strict Content Security Policy blocks it. `imp build` warns about it, see
  below.
- A hashed name depends only on the sources. The same project gives the same names in any folder.
- **A script cannot import CSS.** `import './card.css'` stops the build. A component holds its
  styles in `styles`. A page stylesheet lives in `public/` and the page links it.
- **Never reference a built script by its source name**, such as `/src/main.js` in a host config or
  a test of the output. Only the built HTML knows the hashed name.
- imp adds `<link rel="modulepreload">` to `<head>` for every chunk that a page script imports
  statically. An `import()` chunk gets no tag.
- `build.maxSize` in `imp.json` is a budget in bytes for the whole output. A larger build fails,
  names its largest files and writes nothing.
- The default log level of a built app is `warn`. `IMP_LOG_LEVEL` in the environment file wins.
- imp turns an `import()` into a separate hashed chunk under `chunks/` that loads on demand. It
  emits code that several entries share once. imp writes a chunk only when an entry can reach it. An
  `import()` in code that the build drops, such as the world data of an unused `map`, ships no file.
- **A Web Worker is an entry of its own**: write it as
  `new Worker(new URL('./work.js', import.meta.url), { type: 'module' })` (or `SharedWorker`), with
  a relative string literal. imp bundles `work.js` to `chunks/work-<hash>.js`, shares code with the
  page through chunks, and rewrites the URL. Any other shape, such as `new Worker('/src/work.js')`
  or a computed URL, ships no worker. A worker does not see the import map of the page, so under
  `imp start` it can import only relative modules, not `imp` or a dependency alias. `imp build`
  stops when a module that a worker reaches has such an import. Keep what needs `imp` on the page
  and talk to the worker with `postMessage`.
- **`public/` is the only folder that imp copies**, and its contents arrive at the site root. See
  below.
- **imp puts no skill text into any bundle**, and copies no `*.skill.md` into the output of a page.

## The `public/` folder - static assets

`public/` holds the files that ship without a change. **Its contents are the root of the built
site.** The folder name never appears in a URL. `imp start` also serves the folder at the root. So
one path works in development and in production.

```
my-app/
  index.html            <- the entry page, at the project root (bundled, not copied)
  app.js                <- compiled into the bundle
  public/
    styles.css          -> /styles.css
    favicon.ico         -> /favicon.ico
    assets/logo.png     -> /assets/logo.png
```

```html
<link rel="stylesheet" href="/styles.css">
<img src="/assets/logo.png" alt="">
```

- **Keep the entry HTML at the project root**, never in `public/`. imp bundles the scripts of the
  entry, injects the environment values and adds the PWA tags. `public/` passes through. A page in
  `public/` fails the build, and the message points at it. `imp start` warns that it ignores the
  page.
- **Nothing else reaches the output.** imp does not copy `imp.json`, an environment file, the mocks
  folder or your sources. Your sources are already compiled in.
- **A collision is a build error**, not a silent overwrite. A `public/app.js` against a bundled
  `app.js` fails the build, and the message names the path.
- **The folder name is fixed.** There is no key to configure it. The folder is optional.
- Inside a stylesheet, write an asset URL relative to the stylesheet, as in `url(assets/logo.png)`.
  The URL then survives a base path.

## License notices - `LICENSES.txt`

imp writes `LICENSES.txt` at the root of the output directory, without a change. It merges three
sources:

| Source                                                                        | Covers                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| The MIT license of imp, when the bundle contains imp library code             | The imp library inside the bundle               |
| `dependencies/<alias>/manifest.json` recorded by `imp install`                | SPDX id + license text of every bundled package |
| Legal comments in the bundled code (`/*! */`, `//!`, `@license`, `@preserve`) | Notices the source itself must carry            |

imp merges a duplicate inside each source. It does **not** compare the two sources against each
other, so a package can appear twice. Every script that holds bundled code starts with the line
below. This covers a bundle, a chunk, and the file of an inline module script:

```js
/*! Third-party license notices: /LICENSES.txt */
```

Under `IMP_BASEPATH`, imp prefixes that reference like any other root-absolute URL. When no source
gives a notice, imp emits no file and no comment. That happens only when the bundle contains no imp
code and no third-party code, as with `targetImpHost`. There is no configuration for this.

- Only a dependency that the build links contributes. imp drops a dependency that you declare but do
  not import, and that dependency contributes nothing.
- The build **fails** when a bundled package falls outside the `licenses` policy in `imp.json`. The
  default policy is `"permissive"`, see [dependencies](dependencies.md). imp emits nothing.
- A bundled dependency with no `manifest.json` gives a **warning**, and its licenses are absent from
  the file. Fix it with `imp install`. Never write the manifest by hand.
- `imp install` also leaves the notice of a package in the vendored bundle. Do not remove it by
  hand.

Do not confuse this file with `imp licenses`. That command prints the notices for the tools inside
the imp binary. None of those tools ship in an app. See [update](update.md).

## Analytics lists - `app-analytics.json`

When `imp.json` names a `map`, imp writes `app-analytics.json` at the root of the output: an object
of three sorted lists. It is for the server of an analytics store. It fetches the file from the site
and drops a record that is not on its lists, see [analytics](analytics.md).

```json
{ "pages": ["/", "/invoices/:id"], "zones": ["myapp.invoice-summary"], "outcomes": ["myapp.sent"] }
```

| Key        | Entries                                                                  |
| ---------- | ------------------------------------------------------------------------ |
| `pages`    | the route pattern of every node of the map, with no label or description |
| `zones`    | every zone name of `zone({ name })` that the app can send                |
| `outcomes` | every outcome name of `track(name)` that the app can send                |

- The names come from every module in the bundle, inline module scripts of the page included. imp
  does not read the names of a vendored component in `dependencies/`. The store drops its records.
- An app with no zone gets an empty `zones` list. A project without a `map` gets no
  `app-analytics.json`.
- **Each name must be a literal**: a string, or a template literal with no `${...}`. `zone()` gets
  an object literal with a literal `name`, no spread. Otherwise the build stops and lists every
  call:
  `src/invoice.js:8:14 - zone name is not a literal - imp build lists every zone name for the analytics store, so write the name as a string, like zone({ name: 'myapp.invoice-summary' })`.
- A literal name that breaks the namespace rule is left out of the lists. imp records nothing for
  it.
- A `public/app-analytics.json` is a collision and stops the build.

```
built index.html -> dist/
  app-analytics.json - 4 route patterns, 3 zone names and 1 outcome name, for an analytics store
```

## How to deploy under a sub-path

Set the `IMP_BASEPATH` environment value, see [config](config.md). `imp build` then prefixes every
root-absolute URL that it emits. This covers `href`, `src` and `poster` in your page, each image of
a `srcset` or an `imagesrcset`, the `content` of an `og:image` or a `twitter:image` meta tag, the
PWA manifest, the icons, the worker and its precache list. imp leaves an external `https://...` URL,
a protocol-relative `//...` URL and a relative URL as they are. The router reads the same value, so
the assets and the navigation move together. See [routing](routing.md).

## JS entry - a component

- imp writes one self-contained file. It compiles in imp and every dependency. You can drop the file
  into any app, on any framework.
- **imp always writes `imp-skill.md` beside the bundle**, in the output folder. It is a copy of the
  sidecar `<entry>.skill.md` of the entry module.

- **A JS entry needs its sidecar.** Without it the build stops:
  `no skill for widget.js - a JS entry is a component, and imp build writes its manual to imp-skill.md from widget.skill.md next to it`.
- A JS entry gets no analytics name lists. Only an HTML entry with a `map` gets them.
- **Publish `imp-skill.md` with the bundle, next to the entry module of the package.** `imp install`
  of an imp component needs it, see [dependencies](dependencies.md). So one output folder holds one
  entry. Build each component into its own folder (`imp build alpha.js --output alpha`), or describe
  every component of a barrel in the sidecar of the barrel. See [components](components.md).
- **`targetImpHost: true`** in `imp.json`, see [config](config.md), leaves every `imp` and `imp/...`
  import **bare**. A host imp app then provides the library, and the page holds one shared copy of
  imp instead of two. The host must really provide it, through an import map or a bundler alias.
  Your component then runs on the imp version of the host, which can be newer than the version that
  you built against. When you are not sure, leave the key off and ship a self-contained file. imp
  ignores the key for an HTML entry, because a page is its own host.

## The PWA build (page builds only)

A `pwa` block in `imp.json` makes every page build a PWA build. There is no flag. The block needs at
least `name` and `icon`. A JS entry ignores the block. In one step imp does the following:

- **imp generates the icon set** from that one source. It writes a 192px icon, a 512px icon, a
  padded 512px maskable icon and a 180px apple-touch-icon. Prefer an SVG source. A raster source
  must be 512px or more on its longest edge. If it is smaller, the build warns about upscaling.
- **imp writes `manifest.webmanifest`** with the fields that a browser needs to offer installation.
- **imp writes an offline `sw.js`.** Its precache list is exactly the files of this build, derived
  from the build and not from a folder scan. imp also injects the manifest link, the theme-color
  meta tag, the apple-touch-icon link and a script tag for the registration into `<head>`.

The precache list has three parts:

| Part     | Files                                                                                | When a file does not load                 |
| -------- | ------------------------------------------------------------------------------------ | ----------------------------------------- |
| hashed   | every file under `chunks/`; copied from an earlier build cache when the name matches | the install fails, the next visit retries |
| required | the page, `manifest.webmanifest`, the icons; always downloaded again                 | the install fails, the next visit retries |
| optional | the files of `public/`; always downloaded again                                      | a warning, the install goes on            |

imp leaves out `LICENSES.txt`, `app-analytics.json`, and the host files at the root of `public/`:
`_redirects`, `_headers`, `_routes.json`, `404.html`, `CNAME`, `netlify.toml`, `vercel.json`,
`staticwebapp.config.json`. It also leaves out every path with a part that starts with a dot. imp
URL-encodes each file name. A file that does not fit in a full storage gives a warning, and the
worker loads it from the network.

The caching defaults are fixed and you cannot configure them. The page and its deep links are
network-first, and fall back to the cached shell. A hashed asset is cache-first. imp never caches a
cross-origin response, a request that is not a `GET`, or an error response. A new deploy is a new
cache, so a user is never held on a stale version.

The update is automatic. The new worker takes control at once, and keeps the cache of the build that
was active before it. So a tab that still runs the old build loads its lazy chunks. On `activate`,
the worker deletes every older build cache of its app. It deletes the kept cache when no tab that
was open at the update remains. So an app has at most two build caches. The cache names hold the
scope of the worker, and a worker deletes only the caches of its own scope. Write no update prompt
and no reload code for this.

In development, `imp start` makes the app installable from the same block. But the **offline**
worker comes only from `imp build`. See [start](start.md).

When `imp.json` names a `serviceWorker`, every page build bundles that source and writes it as
`sw.js`. With a `pwa` block, imp registers that worker in the HTML and writes no second worker. Call
`precacheBuild()` in your worker for the same offline behaviour. See
[service-worker](service-worker.md).

## Deploy

Give the host these rules. imp writes no host config.

| Rule                                                                        | Why                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------ |
| serve `index.html` for a path with no file, except under `/chunks/`         | a deep link and a refresh reach the router       |
| a `404` for a missing file under `/chunks/`                                 | a fallback page must never get the chunk cache   |
| `Cache-Control: public, max-age=31536000, immutable` on a file in `chunks/` | every file there has a content hash              |
| `Cache-Control: no-cache` on every other file                               | `index.html` names the current build             |
| keep the `chunks/` files of the previous build                              | an open tab loads its lazy chunks from its build |
| `Content-Security-Policy: script-src 'self'; style-src 'self'` on the page  | see below                                        |

When a lazy chunk of an open tab is gone, the router and the translations fetch the page. If the
page names a newer build, imp loads the current URL again, once per build. See
[routing](routing.md).

Under a sub-path, prefix every path of the rules. Upload `LICENSES.txt` and `app-analytics.json`
with the rest. A PWA update needs no rule of its own: `sw.js` is `no-cache` under the rules above.
The errors of a live app are counted as `error` records of an analytics sink, see
[analytics](analytics.md).

## Content Security Policy

A built app works under `script-src 'self'; style-src 'self'` with no setting, no hash and no nonce.
imp writes no policy and no host file. The host sends the header. `imp build` warns about each
inline construct in the entry HTML that the policy blocks, with its line: a classic inline
`<script>`, an `on*` handler attribute, a `javascript:` URL, a `<style>` element and a `style`
attribute.

| Works under the policy                   | Blocked by the policy                                  |
| ---------------------------------------- | ------------------------------------------------------ |
| every script that imp builds             | a classic inline `<script>` in `index.html`            |
| a `style` prop, as an object or a string | a `style` attribute in `html()` markup                 |
| the styles of every component            | a `<style>` element or a `style` attribute in the HTML |
| `init`, themes and `applyTheme`          | Trusted Types (`require-trusted-types-for`)            |

## Rules an agent gets wrong

- **Write no inline script, `<style>` element or `style` attribute in `index.html`.** Put CSS in a
  file in `public/`, and code in a module. Use the `style` prop, not a `style` attribute in
  `html()`.
- **Add a third-party origin to the policy of the host**, such as the script of an analytics
  provider in `script-src` and its endpoint in `connect-src`. imp never writes the policy.
- **Never put a `chunks` folder in `public/`.** imp writes its hashed files there, and the build
  stops.
- **Never delete `chunks/` on the host before a deploy.** Upload the new files next to the old ones.
  A missing chunk costs an open tab a reload.
- **Never let the fallback to `index.html` answer under `/chunks/`.** A missing chunk must get a
  `404`. See [routing](routing.md) for the setting of each host.
- **Never edit a file in the output directory.** imp deletes and writes the directory again on every
  run.
- **Deploy `LICENSES.txt` with the rest of the output.** The licenses that produce the file forbid
  you to leave it out. It is not a build artifact that you can remove.
- **A static asset belongs in `public/`.** imp does not copy a stylesheet or an image that sits next
  to your sources, although `imp start` serves it with a warning. The build ships `public/` and the
  bundles. `imp build` stops on `new URL('./sheet.png', import.meta.url)` of a file beside a module,
  because that address returns 404 in production. Move the file to `public/`, and load it with
  `url('/sheet.png')` from `imp/router`. For a worker, send that address with `postMessage`.
- **imp writes no source map, and no option turns one on.** A production stack trace points into
  minified code. Handle errors in the app instead: an `error` boundary around each subtree that can
  fail, a `catch` on async work outside a mount, and a sink that forwards the `error` records of
  imp. See [components](components.md) and [analytics](analytics.md).
- **Do not run a build to test a change.** `imp start` serves the source with live reload. Build
  when you ship.
- **`imp build` is always a production build.** It has no development mode and no flag that keeps
  the developer messages. It removes every warning and every debug message of imp, with its text.
  To find a misused prop or option, or to read the debug trace, use `imp start` or `imp test`.
- **Preview a PWA build on a different port from `imp start`.** Its offline worker has root
  scope. It stays registered and serves its cache to the dev server, which looks like stale content
  or a broken live reload. If this happens, unregister the worker and clear the site data in the
  developer tools of the browser.
- **A deep link returns 404 in production** unless the host serves the entry HTML for an unknown
  path. imp emits portable files and does not control the host. See [routing](routing.md) for the
  setting of each host.
- **The fallback must answer a request with no browser headers.** A link checker, a crawler and
  the review of an app store send no `Sec-Fetch-Mode: navigate`. A Cloudflare Worker with
  `"not_found_handling": "single-page-application"` serves the page only to a browser navigation,
  and gives every other request to the Worker, which must serve the page itself. Check with
  `curl -i <deep link>`: it must return `200`.
- `--env` selects an environment, exactly as on `imp start`, see [config](config.md). A shell
  variable that is missing behind a `$env.` value stops the build. imp does not ship an app that is
  half configured.
- **imp resolves a build flag here, not at runtime.** Every `flag('NAME')` becomes a literal. imp
  drops the dead branch, and the chunks that only that branch reached. The output holds no flag name
  and no value. The build prints `flags folded in - NAME off, ...`. An undeclared flag name, or a
  computed one, fails the build. See [build-flags](build-flags.md).
