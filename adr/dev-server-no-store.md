# The dev server tells every cache to keep nothing

## Context

A response without a `Cache-Control` header leaves the rule to each cache on the way. A dev server is
often behind a tunnel with a proxy in front. Cloudflare keeps a `.js` or `.png` file at its edge and
adds `max-age=14400`, so a browser keeps the file for 4 hours too. After an edit, a page then loads a
mix of old and new modules.

## Decision

**The HTTP server of the CLI writes `Cache-Control: no-store` into the head of every response.** The
one function that writes a response adds the header. No handler sets it. The rule covers
`imp start`, `imp preview` and the server of `imp test`, for each file, page, redirect and error.

## Consequences

- A reload shows the last edit, also through a tunnel.
- A new handler cannot forget the header, and no response has it twice.
- Every page load reads every module again. The files are local, so the cost is small.
- The rule is for development only. The host of a built app sets its own cache rules.
