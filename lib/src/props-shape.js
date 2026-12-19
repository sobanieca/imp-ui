import { impLogger } from './logger.js'
import { isPlainObject, isStateShaped } from './render.js'

const CHECKED_ITEMS = 20

const shown = (value) => {
  if (typeof value === 'string') return `'${value}'`
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'function') return 'a function'
  if (Array.isArray(value)) return 'an array'
  if (value instanceof Node) return 'a node'
  return 'an object'
}

const listed = (values) => values.map(shown).join(', ')

const isChoice = (shape) => Array.isArray(shape) && shape.length > 1

const isChoiceValue = (value) => typeof value === 'string' || typeof value === 'number'

const described = (shape) => {
  if (typeof shape === 'string') return 'a string'
  if (typeof shape === 'number') return 'a number'
  if (typeof shape === 'boolean') return 'true or false'
  if (typeof shape === 'function') return 'a function'
  if (isChoice(shape)) return `one of ${listed(shape)}`
  return shape.length === 0 ? 'an array' : 'an array of entries'
}

const fits = (value, shape) => {
  if (isChoice(shape)) return shape.includes(value)
  if (Array.isArray(shape)) return Array.isArray(value)
  return typeof value === typeof shape
}

const checkKeys = (name, path, value, shape) => {
  for (const [key, entry] of Object.entries(value)) {
    if (!Object.hasOwn(shape, key)) {
      const known = listed(Object.keys(shape))
      impLogger.warn(
        path === null
          ? `${name}: unknown prop '${key}' - supported props are ${known}`
          : `${name}: unknown '${path}' key '${key}' - supported keys are ${known}`,
      )
      continue
    }
    checkValue(name, path === null ? key : `${path}.${key}`, entry, shape[key])
  }
}

const checkValue = (name, path, value, shape) => {
  if (shape === null || value === undefined || value === null || isStateShaped(value)) return
  if (isPlainObject(shape)) {
    if (isPlainObject(value)) checkKeys(name, path, value, shape)
    return
  }
  if (!fits(value, shape)) {
    impLogger.warn(`${name}: '${path}' must be ${described(shape)} - got ${shown(value)}`)
    return
  }
  if (Array.isArray(shape) && shape.length === 1) {
    value
      .slice(0, CHECKED_ITEMS)
      .forEach((item, index) => checkValue(name, `${path}[${index}]`, item, shape[0]))
  }
}

export const checkProps = (name, shape, args) => {
  for (const arg of args) {
    if (isPlainObject(arg) && !isStateShaped(arg)) checkKeys(name, null, arg, shape)
  }
}

const shapeProblem = (shape) => {
  if (shape === null || ['string', 'number', 'boolean', 'function'].includes(typeof shape)) {
    return null
  }
  if (isChoice(shape)) {
    return shape.every(isChoiceValue) ? null : 'a list of allowed values holds strings or numbers'
  }
  if (Array.isArray(shape)) return shape.length === 0 ? null : shapeProblem(shape[0])
  if (isPlainObject(shape)) {
    for (const entry of Object.values(shape)) {
      const problem = shapeProblem(entry)
      if (problem !== null) return problem
    }
    return null
  }
  return `${shown(shape)} is not a shape`
}

export const checkShape = (name, shape) => {
  const problem = isPlainObject(shape) ? shapeProblem(shape) : 'props must be an object'
  if (problem !== null) {
    impLogger.warn(
      `component '${name}': ${problem} - a shape value is null, '', 0, true, a function, [], [shape], a list of allowed values or an object of shapes`,
    )
  }
}
