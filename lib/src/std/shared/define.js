import { component } from '../../component.js'
import { withDefaults } from '../../defaults.js'
import { checkProps, checkShape } from '../../props-shape.js'
import { splitArgs } from './args.js'

const tagFor = (name) => `imp-${name.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`)}`

const defined = {}

const define = (name, createDefinition, onFirstUse) => {
  onFirstUse?.()
  const { props: shape, exclusiveProps = [], styles, setup, ...rest } = createDefinition()
  checkShape(name, shape)
  return component(tagFor(name), {
    ...rest,
    styles: styles?.(),
    setup: (self, ...args) => {
      checkProps(name, shape, args)
      const { props, children } = splitArgs(name, args)
      return setup(self, withDefaults(name, shape, exclusiveProps, props), children)
    },
  })
}

export const defineComponent = (name, createDefinition, onFirstUse) =>
  (defined[name] ??= define(name, createDefinition, onFirstUse))
