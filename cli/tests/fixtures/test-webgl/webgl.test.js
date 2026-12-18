import { expect, test } from 'imp/test'

test('the test browser draws with WebGL 2', () => {
  const gl = document.createElement('canvas').getContext('webgl2')
  expect(gl).toEqual(expect.any(WebGL2RenderingContext))
  gl.clearColor(0, 1, 0, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  const pixel = new Uint8Array(4)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  expect([...pixel]).toEqual([0, 255, 0, 255])
})
