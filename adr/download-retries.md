# Downloads - one retry, with a limit on each wait

## Context

imp downloads from the npm registry, from the OSV database, from GitHub Releases and from the Chrome
for Testing site. A connection to such a server can drop, also in the middle of a body. In a test
with 90 installs, 10 at a time, 3 failed on a dropped connection. A server can also accept a
connection and never answer.

## Decision

Every download uses one retry, in the HTTP client of the CLI. imp writes the retry itself, with no
crate for it.

- **imp tries again after a dropped connection, a wait that is too long, a 429 or a 5xx.** A drop in
  the middle of the body counts, also when the body is compressed. imp makes four attempts at most.
- **The delay grows.** imp waits one second, then two, then four. When the answer has a
  `Retry-After` header, imp waits as long as it asks, up to one minute.
- **The limit is on each wait, and not on the total time.** The name lookup, the connection, each
  read and each write have 30 seconds each. So a large package on a slow connection still
  downloads, and a connection that hangs ends.
- **Every other failure is final.** A 404, an unknown host, a refused connection or a certificate
  that is not valid gets one attempt. So a computer with no network fails at once. The integrity
  check and the signature check run after the download, and a failed check never starts a new one.
- **The error names the URL.** After the last attempt, it also names the number of attempts.
- **The daily check for a new imp version does not try again.** It has two seconds in total, because
  it must not delay a command.

## Consequences

- One dropped connection does not stop `imp install`, `imp audit`, `imp update` or a browser
  download.
- A server that never answers stops a command after about two minutes: four waits of 30 seconds,
  with seven seconds of delay between them.
- The OSV queries are POST requests, and imp sends them again too. A query changes nothing on the
  server.
