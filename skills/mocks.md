# mocks - running the app without its backend, from `*.mock.js` files

Point `imp.json` at a folder. The dev server then answers a matching request itself. The dev service
worker, or your own worker when it calls `startDevMode()`, sends each request of the page to the
`imp start` process, where the mocks run. See [service-worker](service-worker.md). **Nothing in the
app changes.** The app keeps its real `baseUrl` and its real calls. There is no stub and no import.
`imp build` never copies the folder.

```json
{ "mocks": { "folder": "mocks", "enabled": true } }
```

Both keys are necessary. `folder` says where the files are. `enabled` says whether the files answer
by default. So a project always states which backend it develops against. A malformed block fails
the command, and the error names the key. See [config](config.md).

```js
// mocks/users.mock.js
export const mocks = [
  {
    match: (request) => request.method === 'GET' && request.path === '/api/users',
    delay: 800,
    handler: () => ({ status: 200, body: [{ id: 'u1', name: 'Ada' }] }),
  },
  {
    match: (request) => request.method === 'POST' && request.path === '/api/users',
    handler: (request) => ({ status: 201, body: { id: 'u3', ...request.body } }),
  },
]
```

Every `*.mock.js` file under the folder exports a `mocks` array of `{ match, handler, delay? }`,
`{ route, handler, delay? }` or `{ route, socket }`. imp also reads a nested folder.

| Key                | Gets                                          | Returns                                                    |
| ------------------ | --------------------------------------------- | ---------------------------------------------------------- |
| `match(request)`   | `{ method, url, path, query, headers, body }` | `true` to answer this request                              |
| `route`            | a string such as `'GET /api/users/:id'`       | answers that method and path; the handler gets `params`    |
| `handler(request)` | the same object                               | `{ status, headers, body }`. Can be async.                 |
| `delay`            | -                                             | milliseconds of simulated latency, so a spinner is visible |

The default `status` is `200`. imp sends a `body` that is not a string as JSON. A request `body`
arrives parsed when the page sent it as JSON. A mock runs in the `imp start` process, not in the
page. It has `setTimeout` and `console`, and no DOM, no `fetch` and no `crypto`.

```js
import { fake } from 'imp/fake'

export const mocks = [
  {
    route: 'GET /api/orders/:orderId',
    handler: (request) => ({ body: findOrder(request.params.orderId) }),
  },
  {
    route: 'POST /api/orders',
    handler: (request) => ({ status: 201, body: { id: fake.guid(), ...request.body } }),
  },
]
```

A `route` matches the whole path, with or without a trailing `/`, and ignores the query. Each
`:name` matches one segment, and imp decodes it into `request.params.name`. Do not write your own
router of regular expressions for a mock API.

## Sockets

An entry with `socket` answers a WebSocket, for [`openSocket`](socket.md) or any other client:

```js
// mocks/rooms.mock.js
const people = new Set()

export const mocks = [
  {
    route: 'GET /api/rooms/:id/live',
    socket: {
      open(socket, request) {
        people.add(socket)
        socket.send(JSON.stringify({ text: `room ${request.params.id}` }))
      },
      message(socket, text) {
        if (text === 'ping') return socket.send('pong')
        for (const other of people) other.send(text)
      },
      close(socket, code, reason) {
        people.delete(socket)
      },
    },
  },
]
```

- Each handler is optional, the `route` must be a `GET`, and `request` has `params` and `query`.
- `socket` is the same object in every handler, so use it as a key of a `Set` or a `Map`.
- `socket.send(text)` takes a string. Use `JSON.stringify`. There are no binary messages.
- `close` runs once, whichever side ended the connection.
- A timer can send a message at any time. There is no `setInterval`: let a `setTimeout` start the
  next one.
- An edit to a mock file closes the sockets with `1012`, and `openSocket` connects again. An error in
  a handler closes that socket with `1011`.
- A path that no socket entry takes answers `404`, with a warning in the terminal.

## Generated data - `imp/fake`

| Call                 | Gives                                                            |
| -------------------- | ---------------------------------------------------------------- |
| `fake.guid()`        | a random version 4 UUID                                          |
| `fake.name()`        | `'First Last'`, such as `'Maria Novak'`                          |
| `fake.email(name?)`  | `'maria.novak42@example.org'`; made from `name` when you pass it |
| `fake.phone()`       | `'+1 415 555 0142'`, always in the fictional `555-01xx` range    |
| `fake.hash(length?)` | `length` hex characters; `32` when you give no length            |
| `fake.address()`     | `{ street, city, postalCode, country }`                          |

- **Every call gives a new random value.** Keep a value in a closure when two requests must agree.
- **Pass the name to `fake.email`** so that a person's email matches the name:
  `const name = fake.name()`, then `fake.email(name)`.
- **The values are not secure.** They come from `Math.random`. Never copy `fake.hash` into a backend.
- **`imp/fake` works in a mock file, a test and a preview.** `imp build` refuses it in an app.

## How to turn the mocks on and off

```
imp start              # what imp.json says
imp start --mock       # this run answers from the mocks folder
imp start --no-mock    # this run goes to the real API
```

The same two flags work on `imp preview`, where the files are fixtures for a previewed component,
and on `imp test`, where they are fixtures for an e2e spec. So `imp test --e2e --mock` runs the
suite with no backend. Set `"enabled": true` while the backend does not exist. Set it to `false`
when the backend exists. A plain `imp start` is then a real run, and you ask for mocking when you
want it.

When the mocks are on, the server says so as it starts. It reports every mocked answer like any
other request, and adds the file and the entry that answered:

```
[INFO] mocks - 2 file(s) from mocks/ answering requests
[HTTP] GET http://localhost:4400/api/users -> 200 802ms (mock: mocks/users.mock.js #1)
```

## Rules an agent gets wrong

- **The first match wins**, in file-path order across all files. Put the specific entry before the
  broad one.
- **imp sends an unmatched request to the real network.** So you can mock the half of an API that
  does not exist yet, while the rest goes to your backend.
- **A thrown error simulates a failed connection, not a `500`.** The request fails in the page as if
  the server were unreachable. To simulate a server error, return `{ status: 500 }`.
- **Mock code runs in a worker thread of the `imp start` process, outside the page and outside the
  service worker.** There is no `document`, no access to app state, and no import from the DOM layer
  of your app. A plain module and a vendored dependency both work.
- **An error thrown outside a handler, such as in a timer, stops only the mocks.** imp reports it,
  and the next request loads the files again with a new state.
- **imp loads the files once per run.** So a closure is how a mock keeps state between requests.
  Examples are a counter that fails every second call, and an in-memory list that remembers a
  `POST`. All tabs share the state. A reload and a stopped service worker keep it.
- **An edit to a mock file, or to a file that it imports, resets the state.** imp loads the files
  again in a new thread. An edit saved during a load starts one more load, so it is never lost. To
  start again from the seed data with no edit, restart `imp start`.
- **An answer is a real response over the network layer of the browser.** So everything after it
  behaves normally. An [http](http.md) client retries a mocked `503`, a `delay` keeps `pending`
  true, and an interceptor runs.
- **Never branch your app on the state of the mocks.** Nothing about mocking ships. imp leaves the
  folder out of the build, and the app cannot see a difference.
- An edit to a mock file reloads the browser like any other change. imp reports a file that fails to
  build, with its line, and the rest of the app continues to run.

The service worker sends imp **every** request that the page makes, so the mocks cover all of them.
This includes `fetch`, XHR and a third-party SDK, not only the requests that imp issues.
`imp preview` and the e2e server are the same dev server, so the same files apply there. See
[start](start.md), [preview](preview.md) and [testing](testing.md).
