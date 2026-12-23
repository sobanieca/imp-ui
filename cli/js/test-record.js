import { installRecordClock } from './record-clock.js'
import {
  bitsPerPixel,
  defaultBitrate,
  encodeMp4,
  frameSize,
  lowestClearBitrate,
} from './video-encoder.js'

const CLOCK_KEY = 'imp.record.clock'
const DEFAULT_FPS = 30
const DEFAULT_UNTIL_LIMIT = 30
const MAX_SIZE_ATTEMPTS = 12
const SIZE_STEP = 0.8
const JPEG_QUALITY = 0.85

const positive = (value, name) => {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !(value > 0)) {
    throw new Error(`record({ ${name} }) must be a positive number, got ${value}`)
  }
  return value
}

const pngBlob = (data) => new Blob([Uint8Array.fromBase64(data)], { type: 'image/png' })

const blobBase64 = async (blob) => new Uint8Array(await blob.arrayBuffer()).toBase64()

async function jpegBase64(blob) {
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
  return blobBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }))
}

async function saved(response) {
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

const kilobytes = (bytes) => `${Math.round(bytes / 100) / 10} kB`
const kbps = (bitrate) => `${Math.round(bitrate / 1000)} kbps`

const stillSeconds = (value) => {
  if (typeof value !== 'number' || !(value >= 0)) {
    throw new Error(`clip.still(seconds) takes a number of seconds from 0, got ${value}`)
  }
  return value
}

export function createRecorder({ page, post, registry, format, log, warn }) {
  return async function record(options = {}) {
    const test = registry.current
    if (!test) throw new Error('record() runs inside a test')
    if (test.recorded)
      throw new Error('record() runs once per test - put each clip in a test of its own')
    test.recorded = true
    const fps = positive(options.fps, 'fps') ?? DEFAULT_FPS
    const maxBytes = positive(options.maxBytes, 'maxBytes')
    const bitrate = positive(options.bitrate, 'bitrate')
    const name = registry.tests.length > 1 ? test.name : undefined
    const frameMs = 1000 / fps
    if (options.viewport) await page.setViewport(options.viewport)
    const { identifier } = await page.evaluateOnNewDocument(installRecordClock, { key: CLOCK_KEY })
    await page.reload({ waitUntil: 'load' })
    const viewport = page.viewport()
    const area = options.clip ?? { x: 0, y: 0, width: viewport.width, height: viewport.height }
    const frames = []
    let stopped = false
    let still

    const alive = () => post('/@imp/alive', {})

    const step = () =>
      page.evaluate(
        (key, ms) => {
          globalThis[Symbol.for(key)].step(ms)
          return new Promise((resolve) => queueMicrotask(resolve))
        },
        CLOCK_KEY,
        frameMs,
      )

    const capture = async () => {
      if (stopped) throw new Error('the clip is saved - record() starts a clip only once per test')
      await step()
      const data = await page.screenshot({
        clip: area,
        type: 'png',
        encoding: 'base64',
        optimizeForSpeed: true,
      })
      frames.push(pngBlob(data))
      if (frames.length % Math.ceil(fps) === 0) await alive()
    }

    const timedFrames = () =>
      frames.map((blob, index) => ({
        blob,
        timestamp: Math.round((index * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      }))

    // A bitrate that is too low for the size of the video gives a file that fits but looks blocky
    // and blurred. The clip is still written; the warning says what to change.
    const lowBitrate = (path, rate, { width, height, seconds }) => {
      const lowest = lowestClearBitrate(width, height, fps)
      if (rate >= lowest) return undefined
      const perPixel = Math.round(bitsPerPixel(rate, width, height, fps) * 1000) / 1000
      const cause = bitrate !== undefined && rate === bitrate ? 'bitrate' : 'maxBytes'
      const fix =
        cause === 'bitrate'
          ? `raise bitrate to at least ${lowest}`
          : `raise maxBytes to about ${Math.ceil((lowest * seconds) / 8)}`
      return `  warning: ${path} is encoded at ${kbps(rate)} (${perPixel} bits per pixel), too low for ${width}x${height} at ${fps} fps - the video looks blocky and blurred. To keep it sharp, ${fix}, or record fewer seconds, a smaller clip, a smaller deviceScaleFactor or a lower fps.`
    }

    const writeMp4 = async () => {
      const timed = timedFrames()
      const seconds = frames.length / fps
      const { width, height } = await frameSize(frames[0])
      let rate = bitrate ?? defaultBitrate(width, height, fps)
      if (maxBytes) rate = Math.min(rate, (maxBytes * 8) / seconds)
      for (let attempt = 1; ; attempt++) {
        const encoded = await encodeMp4(timed, { fps, bitrate: rate, alive })
        const result = await saved(await post('/@imp/clip', { test: name, maxBytes, ...encoded }))
        if (result.written) {
          return { ...result, warning: lowBitrate(result.path, rate, { width, height, seconds }) }
        }
        if (attempt === MAX_SIZE_ATTEMPTS) {
          throw new Error(
            `the clip ${result.path} does not fit maxBytes ${maxBytes} - the smallest file has ${result.bytes} bytes; record fewer seconds or a smaller clip`,
          )
        }
        rate *= Math.min(SIZE_STEP, maxBytes / result.bytes)
      }
    }

    const writeGif = async () => {
      const data = await Promise.all(frames.map(blobBase64))
      const result = await saved(
        await post('/@imp/clip', {
          test: name,
          maxBytes,
          fps,
          frames: data.map((frame, index) => ({ data: frame, timestamp: index / fps })),
        }),
      )
      if (!result.written) {
        throw new Error(
          `the clip ${result.path} has ${result.bytes} bytes, over maxBytes ${maxBytes} - a GIF has no bitrate to lower; record fewer seconds or a smaller clip`,
        )
      }
      return result
    }

    const writeStill = async () => {
      if (still > frames.length / fps) {
        throw new Error(
          `clip.still(${still}) is after the end of the clip, at ${frames.length / fps} s`,
        )
      }
      const index = Math.min(frames.length - 1, Math.round(still * fps))
      const data = await jpegBase64(frames[index])
      const result = await saved(await post('/@imp/still', { test: name, data }))
      log(`  still: ${result.path}`)
    }

    const stop = async () => {
      if (stopped) return
      stopped = true
      await page.removeScriptToEvaluateOnNewDocument(identifier).catch(() => {})
      await page.evaluate((key) => globalThis[Symbol.for(key)]?.stop(), CLOCK_KEY).catch(() => {})
    }

    const save = async () => {
      await stop()
      if (!frames.length)
        throw new Error('the clip has no frames - call clip.play() or clip.until()')
      const result = format === 'gif' ? await writeGif() : await writeMp4()
      log(`  clip: ${result.path} (${kilobytes(result.bytes)}, ${frames.length} frames)`)
      if (result.warning) warn(result.warning)
      if (still !== undefined) await writeStill()
    }

    registry.finishers.push(save)
    registry.restores.push(stop)

    return {
      get frames() {
        return frames.length
      },
      get seconds() {
        return frames.length / fps
      },
      async play(seconds) {
        const count = Math.round(positive(seconds, 'seconds') * fps)
        for (let index = 0; index < count; index++) await capture()
      },
      async until(test, { limit = DEFAULT_UNTIL_LIMIT } = {}) {
        for (let index = 0; index < limit * fps; index++) {
          if (await page.evaluate(test)) return
          await capture()
        }
        if (await page.evaluate(test)) return
        throw new Error(`clip.until() did not see its condition within ${limit} s of clip time`)
      },
      async skip(seconds) {
        const count = Math.round(positive(seconds, 'seconds') * fps)
        for (let index = 0; index < count; index++) await step()
      },
      still(seconds = frames.length / fps) {
        still = stillSeconds(seconds)
      },
    }
  }
}
