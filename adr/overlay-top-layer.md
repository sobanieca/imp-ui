# Overlays are promoted in place to the top layer, behind a module of plain functions

## Context

Every overlay that imp will ship must paint above the rest of the page, take the focus, and be
dismissed. That covers `dialog`, `drawer`, `toast`, `tooltip` and the menu of `menuButton`. The
obvious answer of a library is a `portal` primitive, a registry of z-index values, and a shared
focus trap. All three are wrong here. The top layer of the platform already stacks in the order of
the calls. It closes the topmost overlay first on Escape. `showModal()` brings `::backdrop`, `inert`
on the rest of the document, the entry of the focus, and the restore of the focus. All of that is
inside the floor of imp, see `browser-support-baseline.md`. To move an overlay into a container near
the root of the document would also cost the overlay the adopted stylesheet of its component. It
would break the ARIA id references, which resolve inside one tree scope only, see
`shadow-dom-isolation.md`.

The platform ships two promotions, and not one, and an overlay needs both. `showModal()` gives the
modal frame that owns the screen. `popover="manual"` gives the window that does not own the screen.
`show()` is not the second one, because it promotes nothing. The dialog then stays clipped by
whatever ancestor it sits under. `popover="auto"` is not the second one either, because it dismisses
itself on the first click behind it. That click is the interaction that a non-modal window exists to
permit.

The one thing that the platform does not own yet is the **exit** transition. `@starting-style`
covers the entry everywhere. But an exit in CSS alone needs `transition-behavior: allow-discrete` on
`display`, which Firefox does not implement, see bug 1882408. It also needs the `overlay` property,
to keep the element in the top layer while it animates, and only Chrome ships that. So an exit in
CSS alone does not animate at all in Firefox, and it animates outside the top layer in Safari.

## Decision

**imp promotes an overlay where it renders. The shared code is `lib/src/std/shared/overlay.js`. It
holds plain functions. It is not a component, and it is not a manager singleton.**

- **There is no `portal`, no registry of z-index values, and no focus trap.** `dialog.showModal()`
  promotes an element to the top layer, from inside a shadow root, and it does not move the element.
  So an overlay keeps its stylesheet, its id references and its disposal. The top layer owns the
  stacking, and the order of Escape.
- **There are two helpers, one per promotion, because the two share no line of code.**
  `modalOverlay(dialog)` calls `showModal()`. It adds only what the platform leaves out. It adds a
  dismissal from the backdrop, through `event.target === dialog`, because a click on `::backdrop`
  lands on the element. It adds a **hold on the page scroll, with a reference count**, while any
  modal is open. That is the boundary case that `browser-support-baseline.md` already approved. It
  also adds the closing slide, described below. `panelOverlay(panel)` calls `showPopover()` on an
  element with `popover="manual"`. It adds the **entry and the restore of the focus**, which
  `showModal()` gives for free, and which the popover path does not. On open it focuses the panel,
  which carries `tabindex="-1"`, so a screen reader announces the title. On close it gives the focus
  back to whatever had it, and the platform would leave it on `<body>`. Both helpers return
  `{ open, close }`. Neither one knows about the other.
- **A non-modal overlay holds nothing.** There is no scroll lock, no `inert`, no dismissal from a
  backdrop, and no Escape. A manual popover ignores Escape, and raises no `cancel`. imp adds none. A
  window that somebody parked deliberately must not disappear on a stray keystroke. The page behind
  it stays live, because that is the whole reason to open one.
- **Several non-modal overlays can be open at once.** They stack in the order in which imp showed
  them. imp does not raise one on a click. To raise one means to hide it and to show it again. That
  costs the window its focus, and it plays the entry animation again. That is a worse trade than a
  window that stays where the top layer put it.
- **`overlayMotion(selector)` builds a CSS string.** That follows the spirit of the rest of
  `std/shared`, where shared CSS is a shared string. There is one mechanism for every overlay. It
  fades, and it translates by `--overlay-offset`, which the component sets to the geometry that it
  wants. A drawer uses `-100% 0`. A dialog that rises uses `0 0.5rem`. It keys off **both** states
  of an open overlay. It uses `[open]` for a modal, and `:popover-open` for a manual popover.
  `showPopover()` never sets `open`, and an entry animation that keys on the wrong one never fires,
  and says nothing. The duration is `--imp-duration-medium`, so a theme sets it, and no prop passes
  it. `prefers-reduced-motion: reduce` removes the transitions in the stylesheet. There is no branch
  in JavaScript for it.
- **The scrim is a second builder, `overlayScrim(selector)`, and it is never automatic.** A
  non-modal window also has a `::backdrop`, and that backdrop paints without blocking a single
  click. So to dim the page behind such a window would say "blocked" about a page that is not
  blocked. The component asks for the dim where it means it, as in
  `overlayScrim('.panel[data-modal]')`. `overlayMotion` only fades whatever backdrop is there.
- **imp sequences the exit in JavaScript, and not the entry.** The entry is `@starting-style`. The
  exit sets `data-closing` on the dialog, which is still open, awaits `getAnimations()`, and then
  calls `close()`. This is not JavaScript that stands in for a platform primitive. The platform has
  no call that means "close after the exit transition". It is also the only way in which the exit
  animates in all four current browsers today. imp deletes it on the day when `display` is
  transitionable in Firefox, and `overlay` ships beyond Chrome.
- **imp handles Escape on the `keydown` of the dialog.** The seam cancels the key event and runs the
  closing slide. The platform does not start a close request for a cancelled Escape. That is the
  rule of the HTML close requests, in all four browsers. A close request that the page cannot cancel
  is the reason. Chrome makes `cancel` not cancelable after a close request with no user activation
  between, for example a second Escape. Then a veto would lose to the browser. A `keydown` that a
  child already cancelled is left alone, so an open `comboBox` list takes its Escape first.
- **imp also takes the other close requests, through `cancel`.** `dialog.requestClose()` and the
  back gesture of Android raise `cancel`, and they get the same closing slide. When the browser
  raises a `cancel` that is not cancelable, imp lets the dialog close at once. The `close` listener
  of the seam then gives the page scroll back.
- **A dismissal asks `beforeClose` first.** `dismissal(name, beforeClose)` builds one gate per
  component. Escape, a cancelable `cancel`, a click on the backdrop and the close button all pass
  through it. The check returns `false`, or a promise of `false`, to keep the overlay open. A check
  that throws also keeps it open, and imp logs the error. While a check is pending, a second
  dismissal is ignored, so the app asks once. A close that the app makes through `open` does not
  pass the gate, because the app already decided. Without a check, the gate closes at once, in the
  same tick.
- **A dismissal gets no vocabulary from imp.** Escape and the backdrop close the dialog with no
  return value. So `dialog.returnValue` stays the channel of the platform. An empty value means that
  the user dismissed the dialog. Any other value is what the app closed it with. There is no
  `onDismiss` enum of reasons. The check of `beforeClose` gets no reason either. One answer covers
  every route, because unsaved work is lost the same way on each one.
- **Dragging is the one place where imp writes positioning**, and `draggable(element, handle)` is
  the helper. It captures the pointer. It writes the offset to `--drag-x` and `--drag-y`. It clamps
  the offset, so a title bar can never leave the viewport, and it clamps again on a resize. It also
  handles the **arrow keys on the focusable handle**, so the gesture is not for a pointer only. The
  offset rides on `transform`, while the entry and the exit ride on the `translate` property. The
  two compose in the browser, in place of a fight over one value. That is why a window that somebody
  dragged can still animate out from where the user left it. The position belongs to the instance,
  and imp never stores it. A window that opens again starts from its resting place again.
- **A non-modal window can open at its `anchor`.** The centre of the viewport is where a popover
  lands by default, and on a tall or pinch-zoomed phone screen that centre is outside what the
  person looks at. So a non-modal dialog takes an `anchor` element, the control that opens it. At
  each open imp gives that element an `anchor-name`, and CSS anchor positioning places the panel
  under the control, centred on it, or above it when it does not fit below. The panel is capped to
  the room it has and scrolls inside, and it follows the control when the page scrolls. The drag
  offset still rides on `transform`, so a dragged anchored window moves the same way.
- **The anchor reference is a `::part` rule in the scope of the anchor.** An anchor name is a
  tree-scoped name, and a reference resolves only in the tree scope that declares it. The panel
  lives in the shadow tree of the dialog, and the control lives in the tree of the component that
  renders both. A `position-anchor` written on the panel never finds the name. So the panel is
  `part="panel"`, and imp adopts one constructed stylesheet into the tree of the control, with the
  rule `[data-imp-dialog="N"]::part(panel) { position-anchor: --imp-dialog-N }`. That declaration is
  in the scope of the name, and it reaches the panel through the part. The rule follows from this:
  the anchor must be in the tree of the dialog's host, or inside a component in that tree, in which
  case imp names that component's host. A host renders no box, so imp warns and asks for a `span`
  around it. An anchor in an ancestor tree is out of reach, and the window opens centred.
- **A component delays an initial open to `onMount`.** Both promotions throw an `InvalidStateError`
  on an element that is not in the document. `setup` returns its tree before imp puts that tree in
  the shadow root. So a dialog whose `open` is already true at mount opens in `onMount`, on the next
  frame, in place of during the mount, which would throw. Only the first open needs that. Every
  later open runs against an element that is connected.
- **The modal seam reports a close at once.** The browser fires the `close` event of a dialog one
  task after `close()`. The seam calls its `onClose` callback right after `dialog.close()`, and again
  on the `close` event, and a component writes its open state back from that callback. So an open
  request in the same task never opens a dialog that is closing. The seam takes the scroll hold of
  the page once per overlay, so two opens never leave a hold behind.
- **The tests see the real top layer.** A unit test runs in a real page, see
  `two-level-testing.md`, so the entry of the focus, the restore of the focus, the inert page and
  the sequence from Escape to `cancel` to `close` are the ones of the browser. A light dismiss needs
  real input, so an e2e spec presses `Escape` on every panel.

## Consequences

- The mobile drawer of `shell` is the first consumer, and it now owns none of this. Its dismissal
  from the backdrop, its `showModal()` call, and its motion CSS, are three lines of the seam. Every
  later overlay inherits the same dismissal, the same hold on the scroll, and the same motion, and
  it decides none of that again.
- The closing slide runs in Chrome, in Firefox and in Safari, because imp sequences it. The price is
  one `await` between "the user dismissed it" and the `close()` call. A component that moves DOM on
  a close, such as the shell, which moves its sidebar back into the frame, does that work in the
  `close` listener. It then sees a dialog that has already finished its animation.
- A form with unsaved work keeps its dialog or drawer open with one prop,
  `beforeClose: () => !dirty.get() || confirmDiscard()`. The same prop makes a mandatory dialog,
  with `() => false`, and a dialog that holds while a request runs, with `() => !saving.get()`. So
  imp adds no `closedby` prop and no busy flag. The router asks the same kind of check before it
  leaves a route, see `client-side-router.md`.
- `closedby="any"` would delete the handler for a click on the backdrop completely, and
  `requestClose()` already works. The attribute is not usable yet. Chrome 134 and Firefox 141 ship
  it, and Safari has it in a preview only. So the handler stays until the attribute is
  interoperable, and its removal is a pure subtraction.
- `drawer` shares the seam with `dialog`, and it shows what this ADR claims. It uses the same two
  promotions, the same `open` contract, and the same `modal` boolean, as `dialog`. The only thing
  that it owns is its geometry. It docks to the inline end, with `margin-inline-start: auto`. Its
  size comes from `--imp-drawer-inline-size`. It enters along `--overlay-offset: 100% 0`, which
  `:dir(rtl)` mirrors. There is no side prop. The contextual panel has one place, and a panel from
  the start of the line is the drawer of the shell. It also has no phone mode. imp caps the panel at
  `85dvi`, and on a narrow screen that already is the phone form. So nobody added a breakpoint, see
  `responsive-fluid-values-only.md`.
- `dialog` is the first consumer of both halves, and it is **one component with a `modal` boolean**,
  and not two components. The modes differ in which promotion they call, and in nothing else. They
  share the frame, the title bar, the content and the close button. imp reads `modal` once, at
  mount. To change it on a live dialog would mean to unwind one promotion, and to build the other,
  with the focus and the scroll state to reconcile across the gap.
- The anchored layer uses neither helper here. A panel that hangs from a trigger is a
  `popover="auto"` element, and CSS anchor positioning places it. imp builds it as the
  `anchoredStyles` string builder, beside the two helpers. It has no runtime at all. The menu of
  `menuButton` and of `breadcrumbs`, the panel of `datePicker`, of `emojiPicker` and of `reactions`,
  the list of `comboBox`, and the pickers of `richTextEditor` use it. `tooltip` places its tip with
  CSS anchor positioning too, and the region of `toast` is a manual popover in a corner of the
  viewport.

## The anchored panel

`anchoredStyles({ trigger, panel, placement, align })` writes one CSS string. Each line answers one
fact about the four current browsers:

- **`anchor-name` goes on the trigger, and `position-anchor` goes on the panel, always.** The
  initial value of `position-anchor` settled only in Chrome 151, Firefox 151 and Safari 27. So no
  panel depends on it. Every instance can use the same literal `--imp-anchor`, because a tree scope
  contains the name.
- **`position-area` is written in logical keywords**, such as `block-end span-inline-end`. So a
  right-to-left page mirrors the panel with no rule of its own.
- **`position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline`** keeps the panel on
  the screen when the trigger sits at an edge or in a corner.
- **`position-try-order: most-block-size` picks the side with the most room, and the panel is capped
  to that room.** The panel has `max-block-size: calc(100% - 2 * space-1)`, and the percentage
  resolves against the area that `position-area` chose. So a menu that is taller than the space on
  either side of its trigger takes the larger side and scrolls inside it. It never runs off the
  screen. The price is that a short panel under a trigger in the lower half of the screen opens
  upwards. Chrome 125, Firefox 148 and Safari 26 ship the property.
- **`position-visibility: anchor-visible`** hides the panel when the trigger scrolls out of view.
  The CSSWG renamed the plural `anchors-visible` to it, and Chrome warns that the plural is
  deprecated. Chrome 157, Firefox 162 and Safari 27 ship the singular keyword.
- **A panel whose trigger is no button opens with `showPopover({ source })`.** `popovertarget`
  works only on a button, and the light dismiss closes an `auto` popover on a press outside it and
  outside its invoker. So the list of `comboBox` names its frame as the `source`: a press on the
  input keeps the list open, and a press anywhere else closes it, also a tap on a phone that moves
  no focus. Chrome 133, Firefox 144 and Safari 26 ship the option.
- **`:not(:popover-open) { display: none }` hides a closed panel.** The rule of the user agent that
  does the same uses a selector of one class. A `display` that a component sets on its own panel
  would win against it, and the panel would paint at all times.

**A panel anchors to a box of its own root, never to a nested control.** A component host is
`display: contents`, so an `anchor-name` on a host names no box. The name cannot cross a tree scope
either, see `joined-control-seam.md`. So every anchored component places its `anchor-name` on an
element of its own root.

**A trigger and its panel are rendered by one component.** An ARIA id reference does not cross a
shadow root, and `anchor-name` and `position-anchor` resolve inside one tree scope. Both force a
trigger and its panel into the same shadow root. That is why the seam is a module and not an
`overlay()` wrapper. It is also why a panel is a prop of the component that renders its trigger, as
in `menuButton({ items })`, and never `menu(button(...))`.

**So `tooltip` cannot name its control.** The child of `tooltip({ text }, button(...))` is an
`imp-button` host. `aria-describedby` on a host with no role names nothing. So `tooltip` is visual
only. It wraps the control in a box of its own root and anchors the tip to that box. The control
carries its own accessible name, and the tooltip text must never be the only name of a control.

**A placement is proven against the served app.** The e2e suite pins the trigger of the menu, of `datePicker` and of
`comboBox` to each edge and each corner of the viewport, and asserts the side that the panel took.
It also asserts the corner of the `toast` region in both directions.
