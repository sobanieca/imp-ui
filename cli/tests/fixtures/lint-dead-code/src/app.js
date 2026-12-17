import { mount } from 'imp'
import { div } from 'imp/html'
import { greeting } from './lib.js'
import { format } from './util/index.js'

new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })

mount('#app', () => div(format(greeting)))
