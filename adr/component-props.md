# Components declare the shape of their props

## Context

A component takes a plain object of props. A typo, a renamed prop or a value of the wrong type did
nothing visible: the component ignored it or used a default. Only the standard components logged an
unknown prop, from a flat list of names, and only when the component mounted. A custom component had
no way to declare its props. The lint could not check a call of a custom component, and it could
not check a value.

The declaration must stay plain JavaScript, with no type language and no build step
(`native-toolchain`). One declaration must serve the runtime and the lint, so that they cannot
drift.

## Decision

- **`component()` takes an optional `props` shape.** Each value is an example of its type: `''`, `0`,
  `true`, `() => {}`, `[]`, `[shape]`, an object of shapes, or `null` for any value. An array of two
  or more strings or numbers lists the allowed values. A list of allowed values is an array and not
  a `'a|b'` string, so a standard component names the constant that its styles use, and a number can
  be an allowed value.
- **The shape gives types only, not defaults.** Every prop is optional. `undefined`, `null` and a
  state always pass, because the check cannot see the value of a state. An object shape checks only
  a plain object, so a prop that takes content or data accepts DOM. A prop of more than one type is
  `null`. The vocabulary has no unions, no required props and no ranges.
- **The factory checks each call in development.** It warns about an unknown prop or key and a value
  of the wrong type. It checks the first 20 items of an array, so a long list costs little. `setup`
  receives the arguments unchanged. A component without `props` checks nothing.
- **`imp build` removes the checks.** The pass that removes the developer messages
  (`built-in-logger`) also replaces each `checkProps(...)` and `checkShape(...)` call of the library
  with `void 0`. The shape itself stays in the bundle as plain data.
- **The standard components use the same shape** (`standard-component-library`). It replaces their
  flat list of names and the separate list of nested keys of `shell`.
- **`imp/component-props` reads the shapes statically.** It reads the `props` of a standard
  component from the embedded library, and the `props` of a custom component from the file that
  defines it. It follows relative imports, re-exports and `export *` across the files of the
  project, to a depth of 16. It checks the keys of each object literal of a call and each literal
  value. It reports a `props` that it cannot read at the definition.

## Consequences

- A rename of a prop fails `imp lint` at every call, in the app and in the components of the app.
- The lint checks literals only. A variable, a call or a state passes, so the check is partial by
  design.
- The lint reads the modules that a file imports, once for each file that it lints. A project of
  some hundred files reads each imported module a few times. Each read is one parse.
- A `props` built at runtime, such as a call or a computed key, cannot be checked by the lint. The
  lint reports it, so an author writes literals.
- A production bundle carries the shape data of each component that it uses, some hundred bytes for
  a large one, and none of the checks.
