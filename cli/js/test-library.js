const REGISTRY_KEY = Symbol.for('imp.test.registry')

const registry = (globalThis[REGISTRY_KEY] ??= {
  tests: [],
  focused: false,
  beforeAll: [],
  beforeEach: [],
  afterEach: [],
  afterAll: [],
  spies: [],
  restores: [],
  finishers: [],
  current: null,
  running: false,
})

function register(mode, name, run, options) {
  if (typeof name !== 'string' || !name) {
    throw new TypeError('test(name, fn) - name must be a non-empty string')
  }
  if (typeof run !== 'function') {
    throw new TypeError(`test('${name}', fn) - fn must be a function`)
  }
  if (mode === 'only') registry.focused = true
  registry.tests.push({
    name,
    run,
    mode,
    timeout: options?.timeout,
    fakeTimers: options?.fakeTimers,
  })
}

export function test(name, run, options) {
  register('normal', name, run, options)
}
test.only = (name, run, options) => register('only', name, run, options)
test.skip = (name, run, options) => register('skip', name, run, options)

export const beforeAll = (hook) => registry.beforeAll.push(hook)
export const beforeEach = (hook) => registry.beforeEach.push(hook)
export const afterEach = (hook) => registry.afterEach.push(hook)
export const afterAll = (hook) => registry.afterAll.push(hook)

function makeSpy(implementation) {
  const spy = function (...args) {
    spy.calls.push(args)
    return typeof implementation === 'function' ? implementation.apply(this, args) : undefined
  }
  spy.calls = []
  registry.spies.push(spy)
  return spy
}

export function spy(target, method, implementation) {
  const patchesMethod =
    (typeof target === 'object' || typeof target === 'function')
    && target !== null
    && typeof method === 'string'
  if (!patchesMethod) return makeSpy(target)
  const original = target[method]
  if (typeof original !== 'function') {
    throw new TypeError(`spy(object, '${method}') - '${method}' is not a method on the object`)
  }
  const wrapped = makeSpy(implementation ?? ((...args) => original.apply(target, args)))
  target[method] = wrapped
  if (registry.running) registry.restores.push(() => (target[method] = original))
  return wrapped
}

export const mockModule = () => {}

const typeTag = (value) => Object.prototype.toString.call(value).slice(8, -1)

const isDomNode = (value) =>
  typeof value?.nodeType === 'number' && typeof value?.nodeName === 'string'

const ASYMMETRIC = Symbol.for('imp.test.asymmetric')
const asymmetric = (label, match) => ({ [ASYMMETRIC]: true, label, match })
const isAsymmetric = (value) =>
  value !== null && typeof value === 'object' && value[ASYMMETRIC] === true

const matchesConstructor = (constructor, actual) => {
  switch (constructor) {
    case String:
      return typeof actual === 'string' || actual instanceof String
    case Number:
      return typeof actual === 'number' || actual instanceof Number
    case Boolean:
      return typeof actual === 'boolean'
    case BigInt:
      return typeof actual === 'bigint'
    case Symbol:
      return typeof actual === 'symbol'
    case Function:
      return typeof actual === 'function'
    case Object:
      return actual !== null && typeof actual === 'object'
    default:
      return actual != null && actual instanceof constructor
  }
}

const clip = (text) => (text.length > 200 ? `${text.slice(0, 200)}...` : text)

export function stringify(value) {
  if (isAsymmetric(value)) return value.label
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'function') return `[function ${value.name || '(anonymous)'}]`
  if (typeof value === 'bigint') return `${value}n`
  if (isDomNode(value)) return clip(value.outerHTML ?? `#${value.nodeName.toLowerCase()}`)
  const tag = typeTag(value)
  if (tag === 'Error') return `${value.name}: ${value.message}`
  if (tag === 'RegExp' || tag === 'Date') return String(value)
  if (tag === 'Map') return `Map(${stringify([...value.entries()])})`
  if (tag === 'Set') return `Set(${stringify([...value.values()])})`
  try {
    const json = JSON.stringify(value, (_key, entry) =>
      typeof entry === 'bigint' ? `${entry}n` : entry,
    )
    if (json !== undefined) return clip(json)
  } catch {
    // fall through for cyclic values
  }
  return clip(String(value))
}

export function deepEqual(a, b) {
  if (isAsymmetric(b)) return b.match(a)
  if (isAsymmetric(a)) return a.match(b)
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (isDomNode(a) || isDomNode(b)) return false
  const tag = typeTag(a)
  if (tag !== typeTag(b)) return false
  if (tag === 'Date') return a.getTime() === b.getTime()
  if (tag === 'RegExp') return String(a) === String(b)
  if (Array.isArray(a)) {
    return (
      Array.isArray(b)
      && a.length === b.length
      && a.every((entry, index) => deepEqual(entry, b[index]))
    )
  }
  if (tag === 'Set') {
    return (
      a.size === b.size && [...a].every((entry) => [...b].some((other) => deepEqual(entry, other)))
    )
  }
  if (tag === 'Map') {
    return (
      a.size === b.size
      && [...a].every(([key, entry]) => b.has(key) && deepEqual(entry, b.get(key)))
    )
  }
  if (tag !== 'Object') return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
  )
}

class ExpectationError extends Error {
  name = 'ExpectationError'
}

const fail = (lines) => {
  throw new ExpectationError(lines.join('\n'))
}

const CONTROL_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'DisclosureTriangle',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'tree',
  'treeitem',
])

const ROLELESS = new Set(['generic', 'none', 'presentation', 'Unknown'])

const isPuppeteerPage = (value) => typeof value?.accessibility?.snapshot === 'function'

const isPuppeteerElement = (value) =>
  typeof value?.asElement === 'function' && typeof value?.frame?.page === 'function'

const describeElement = (element) => {
  const describe = (node) =>
    `${node.localName}${node.id ? `#${node.id}` : ''}${[...node.classList]
      .map((name) => `.${name}`)
      .join('')}`
  const parts = [describe(element)]
  let host = element.getRootNode().host
  while (host) {
    parts.unshift(describe(host), '>>>')
    host = host.getRootNode().host
  }
  return parts.join(' ')
}

const focusableWithoutNativeRole = (scope) => {
  const NATIVE = 'a[href], button, input, select, textarea, summary, iframe, audio, video'
  const found = []
  const flatParent = (node) => node.assignedSlot ?? node.parentElement ?? node.parentNode?.host
  const hiddenFromAssistiveTechnology = (element) => {
    if (!element.checkVisibility({ visibilityProperty: true })) return true
    for (let node = element; node; node = flatParent(node)) {
      if (node.inert || node.getAttribute('aria-hidden') === 'true') return true
    }
    return false
  }
  const consider = (element) => {
    const inTabOrder = element.hasAttribute('tabindex') && element.tabIndex >= 0
    const editingRoot = element.isContentEditable && !element.parentElement?.isContentEditable
    if (!inTabOrder && !editingRoot) return
    if (element.matches(NATIVE) || hiddenFromAssistiveTechnology(element)) return
    found.push(element)
  }
  const visit = (root) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) visit(element.shadowRoot)
      consider(element)
    }
  }
  if (scope) {
    consider(scope)
    if (scope.shadowRoot) visit(scope.shadowRoot)
  }
  visit(scope ?? document)
  return found
}

async function accessibilityProblems(target) {
  const page = isPuppeteerPage(target) ? target : target.frame.page()
  const root = isPuppeteerPage(target) ? null : target
  const tree = await page.accessibility.snapshot({ root, interestingOnly: false })
  const problems = []
  const unnamed = []
  const walk = (node) => {
    if (!node) return
    if (CONTROL_ROLES.has(node.role) && !node.name) unnamed.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree)
  for (const node of unnamed) {
    const element = await node.elementHandle()
    const where = element ? await element.evaluate(describeElement) : 'an element'
    problems.push(`${node.role} with no accessible name: ${where}`)
  }
  const candidates = root
    ? await root.evaluateHandle(focusableWithoutNativeRole)
    : await page.evaluateHandle(focusableWithoutNativeRole, null)
  for (const property of (await candidates.getProperties()).values()) {
    const element = property.asElement()
    if (!element) continue
    const node = await page.accessibility.snapshot({ root: element, interestingOnly: false })
    if (!node || ROLELESS.has(node.role)) {
      problems.push(`focusable element with no role: ${await element.evaluate(describeElement)}`)
    }
  }
  return problems
}

const describeCall = (negated, matcher, argument) =>
  `expect(received)${negated ? '.not' : ''}.${matcher}(${argument !== undefined ? argument : ''})`

function buildMatchers(received, negated) {
  const check = (pass, matcher, { expected, expectedLabel = 'expected', argument } = {}) => {
    if (pass !== negated) return
    const lines = [describeCall(negated, matcher, argument)]
    if (expected !== undefined || expectedLabel !== 'expected') {
      lines.push(`  ${expectedLabel}: ${expected}`)
    }
    lines.push(`  received: ${stringify(received)}`)
    fail(lines)
  }

  const matchers = {
    toEqual(expected) {
      check(deepEqual(received, expected), 'toEqual', {
        expected: stringify(expected),
        argument: stringify(expected),
      })
    },
    toContain(expected) {
      const pass =
        typeof received === 'string'
          ? received.includes(expected)
          : Array.from(received ?? []).some(
              (entry) => Object.is(entry, expected) || deepEqual(entry, expected),
            )
      check(pass, 'toContain', {
        expected: stringify(expected),
        expectedLabel: 'looking for',
        argument: stringify(expected),
      })
    },
    toMatch(expected) {
      const pattern = expected instanceof RegExp ? expected : null
      const pass =
        typeof received === 'string'
        && (pattern ? pattern.test(received) : received.includes(String(expected)))
      check(pass, 'toMatch', {
        expected: stringify(expected),
        expectedLabel: 'pattern',
        argument: stringify(expected),
      })
    },
    toBeTruthy() {
      check(!!received, 'toBeTruthy')
    },
    toBeGreaterThan(expected) {
      check(received > expected, 'toBeGreaterThan', {
        expected: stringify(expected),
        argument: stringify(expected),
      })
    },
    toBeLessThan(expected) {
      check(received < expected, 'toBeLessThan', {
        expected: stringify(expected),
        argument: stringify(expected),
      })
    },
    toHaveAccessibleControls() {
      const call = `expect(page)${negated ? '.not' : ''}.toHaveAccessibleControls()`
      if (!isPuppeteerPage(received) && !isPuppeteerElement(received)) {
        fail([
          `${call} - the received value must be the page of an e2e test, or an element from page.$()`,
        ])
      }
      return accessibilityProblems(received).then((problems) => {
        if ((problems.length === 0) !== negated) return
        fail([
          call,
          ...(negated
            ? ['  every control has a role and an accessible name']
            : problems.map((problem) => `  ${problem}`)),
        ])
      })
    },
    toThrow(expected) {
      if (typeof received !== 'function') {
        fail(['expect(fn).toThrow() - the received value must be a function'])
      }
      const matches = (error) => {
        if (expected === undefined) return true
        const message = error instanceof Error ? error.message : String(error)
        return expected instanceof RegExp
          ? expected.test(message)
          : message.includes(String(expected))
      }
      const settle = (thrown, error) => {
        const pass = thrown && matches(error)
        if (pass === negated) {
          const lines = [
            describeCall(
              negated,
              'toThrow',
              expected === undefined ? undefined : stringify(expected),
            ),
          ]
          if (expected !== undefined) lines.push(`  expected error: ${stringify(expected)}`)
          lines.push(thrown ? `  thrown: ${stringify(error)}` : '  nothing was thrown')
          fail(lines)
        }
      }
      let result
      try {
        result = received()
      } catch (error) {
        settle(true, error)
        return
      }
      if (result && typeof result.then === 'function') {
        return result.then(
          () => settle(false),
          (error) => settle(true, error),
        )
      }
      settle(false)
    },
  }

  if (!negated) {
    Object.defineProperty(matchers, 'not', {
      get: () => buildMatchers(received, true),
    })
  }
  return matchers
}

export function expect(received) {
  return buildMatchers(received, false)
}

expect.anything = () =>
  asymmetric('anything()', (actual) => actual !== null && actual !== undefined)
expect.any = (constructor) =>
  asymmetric(`any(${constructor?.name ?? String(constructor)})`, (actual) =>
    matchesConstructor(constructor, actual),
  )
expect.stringContaining = (text) =>
  asymmetric(
    `stringContaining(${stringify(text)})`,
    (actual) => typeof actual === 'string' && actual.includes(text),
  )
expect.stringMatching = (pattern) =>
  asymmetric(
    `stringMatching(${stringify(pattern)})`,
    (actual) =>
      typeof actual === 'string'
      && (pattern instanceof RegExp ? pattern.test(actual) : actual.includes(String(pattern))),
  )
expect.arrayContaining = (items) =>
  asymmetric(
    `arrayContaining(${stringify(items)})`,
    (actual) =>
      Array.isArray(actual)
      && items.every((item) => actual.some((entry) => deepEqual(entry, item))),
  )
expect.objectContaining = (shape) =>
  asymmetric(
    `objectContaining(${stringify(shape)})`,
    (actual) =>
      actual !== null
      && typeof actual === 'object'
      && Object.keys(shape).every((key) => key in actual && deepEqual(actual[key], shape[key])),
  )
expect.closeTo = (value, digits = 2) =>
  asymmetric(
    `closeTo(${value})`,
    (actual) => typeof actual === 'number' && Math.abs(actual - value) < 10 ** -digits / 2,
  )
