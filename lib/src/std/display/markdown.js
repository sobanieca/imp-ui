import { defineComponent } from '../shared/define.js'
import { div } from '../../api/html.js'
import { impLogger } from '../../logger.js'
import { isStateShaped } from '../../render.js'
import { allowedOr, bindValue } from '../shared/args.js'
import { MARKDOWN_FORMATS, markdownToNodes } from './markdown-read.js'
import { markdownViewStyles } from './markdown-view.js'
import { fontFamily, token } from '../shared/css.js'

const NAME = 'markdown'

const styles = () => `
  :host {
    display: block;
  }

  .prose {
    ${fontFamily()}
    color: ${token('color-text')};
    font-size: ${token('font-size-md')};
    line-height: ${token('line-height-normal')};
    overflow-wrap: anywhere;
  }

${markdownViewStyles('.prose')}

  @media (forced-colors: active) {
    .prose blockquote { border-inline-start-color: CanvasText }
    .prose hr { border-block-start-color: CanvasText }
  }
`

const sourceOf = (props, children) => {
  if (children.length > 0) {
    impLogger.warn(`${NAME}: takes no children - pass the markdown as the 'text' prop`)
  }
  const { text } = props
  if (text === undefined || text === null) return ''
  if (typeof text === 'string' || isStateShaped(text)) return text
  impLogger.warn(`${NAME}: 'text' must be a string, or a state that holds one - showing none`)
  return ''
}

const PROPS = {
  text: '',
  format: MARKDOWN_FORMATS,
}

const definition = {
  styles,
  props: PROPS,
  setup: (self, props, children) => {
    const format = allowedOr(props.format, MARKDOWN_FORMATS, 'document')
    const prose = div({ class: 'prose' })
    bindValue(self, sourceOf(props, children), (value) => {
      const text = value === null || value === undefined ? '' : value
      prose.replaceChildren(...markdownToNodes(text, { format }))
    })
    return prose
  },
}

export const markdown = (...args) => defineComponent(NAME, () => definition)(...args)
