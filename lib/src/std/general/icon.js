import { defineComponent } from '../shared/define.js'
import { bindValue, oneOf } from '../shared/args.js'
import { impLogger } from '../../logger.js'
import { isPlainObject } from '../../render.js'
import { paletteNames } from '../../theme-colors.js'
import { SIZES, token } from '../shared/css.js'

const NAME = 'icon'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

const SIZE_LENGTHS = { sm: '1rem', md: '1.5rem', lg: '2rem' }

const CURRENT = 'current'

const ROLE_TOKENS = {
  primary: 'color-primary',
  secondary: 'color-secondary',
  text: 'color-text',
  border: 'color-border',
  danger: 'color-danger',
  success: 'color-success',
  warning: 'color-warning',
  info: 'color-info',
}

let names = null

const colorNames = () => (names ??= [CURRENT, ...Object.keys(ROLE_TOKENS), ...paletteNames()])

const colorToken = (name) => token(ROLE_TOKENS[name] ?? `color-${name}`)

const colorRules = () =>
  colorNames()
    .filter((name) => name !== CURRENT)
    .map((name) => `  .color-${name} { color: ${colorToken(name)} }`)
    .join('\n')

// An icon with no size takes --imp-icon-size, which a control sets for the icons
// it holds, so an icon in a button follows the type of the button.
const autoLength = () => `var(--imp-icon-size, ${SIZE_LENGTHS.md})`

const sizeRules = () =>
  [
    ...SIZES.map(
      (size) =>
        `  .size-${size} { inline-size: ${SIZE_LENGTHS[size]}; block-size: ${SIZE_LENGTHS[size]} }`,
    ),
    `  .size-auto { inline-size: ${autoLength()}; block-size: ${autoLength()} }`,
  ].join('\n')

// The host sits on the line of the text around it, so an icon in a link or a heading
// stays beside its words.
const styles = () => `
  :host {
    display: inline-block;
    vertical-align: middle;
  }

  svg {
    display: block;
    flex: none;
    color: currentColor;
    stroke-width: ${token('icon-stroke-width')};
  }

${sizeRules()}

${colorRules()}
`

export const isDrawing = (value) =>
  Array.isArray(value)
  && value.length > 0
  && value.every(
    (node) =>
      Array.isArray(node)
      && node.length === 2
      && typeof node[0] === 'string'
      && node[1] !== null
      && typeof node[1] === 'object',
  )

const applySize = (svg, size) => {
  if (size === undefined || size === null) return svg.classList.add('size-auto')
  if (SIZES.includes(size)) return svg.classList.add(`size-${size}`)
  svg.style.inlineSize = String(size)
  svg.style.blockSize = String(size)
  if (svg.style.blockSize) return
  impLogger.warn(
    `${NAME}: 'size' must be one of 'sm', 'md', 'lg' or a CSS length like '2rem' - got '${size}', using 'md'`,
  )
  svg.classList.add('size-md')
}

const draw = (svg, drawing) => {
  for (const [element, attributes] of drawing) {
    const node = document.createElementNS(SVG_NAMESPACE, element)
    for (const [attribute, value] of Object.entries(attributes)) {
      node.setAttribute(attribute, value)
    }
    svg.append(node)
  }
}

const PROPS = {
  icon: null,
  size: null,
  color: null,
  label: '',
}

const definition = {
  styles,
  props: PROPS,
  setup: (self, props, children) => {
    if (children.length > 0) {
      impLogger.warn(`${NAME}: takes no content - pass an icon from 'imp/icons' as 'icon'`)
    }
    const svg = document.createElementNS(SVG_NAMESPACE, 'svg')
    applySize(svg, props.size)
    const color = oneOf(NAME, 'color', props.color, colorNames(), CURRENT)
    if (color !== CURRENT) svg.classList.add(`color-${color}`)
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    if (isDrawing(props.icon)) draw(svg, props.icon)
    else {
      impLogger.warn(
        `${NAME}: 'icon' must be an icon from 'imp/icons' like luUser - run 'imp skill icons'`,
      )
    }
    if (props.label === undefined) svg.setAttribute('aria-hidden', 'true')
    else {
      svg.setAttribute('role', 'img')
      bindValue(self, props.label, (value) => svg.setAttribute('aria-label', String(value)))
    }
    return svg
  },
}

const withIconArgument = (args) => {
  const drawing = args.find(isDrawing)
  if (!drawing) return args
  const rest = args.filter((arg) => arg !== drawing)
  const propsIndex = rest.findIndex(isPlainObject)
  if (propsIndex === -1) return [{ icon: drawing }, ...rest]
  return rest.with(propsIndex, { icon: drawing, ...rest[propsIndex] })
}

export const icon = (...args) => defineComponent(NAME, () => definition)(...withIconArgument(args))
