import { installRecordClock } from './record-clock.js'
import { defaultBitrate, encodeMp4, frameSize } from './video-encoder.js'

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

const extension = (path) => /\.([a-z0-9]+)$/i.exec(String(path))?.[1]?.toLowerCase()

const pngBlob = (data) => new Blob([Uint8Array.fromBase64(data)], { type: 'image/png' })

const blobBase64 = async (blob) => new Uint8Array(await blob.arrayBuffer()).toBase64()

async function jpegBase64(blob) {
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
  return blobBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }))
}

async function savedBytes(response) {
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result.bytes
}

const kilobytes = (bytes) => `${Math.round(bytes / 100) / 10} kB`

export function createRecorder({ page, post, log, onTestEnd }) {
  return async function record(options = {}) {
    const fps = positive(options.fps, 'fps') ?? DEFAULT_FPS
    const maxBytes = positive(options.maxBytes, 'maxBytes')
    const bitrate = positive(options.bitrate, 'bitrate')
    const frameMs = 1000 / fps
    if (options.viewport) await page.setViewport(options.viewport)
    const { identifier } = await page.evaluateOnNewDocument(installRecordClock, { key: CLOCK_KEY })
    await page.reload({ waitUntil: 'load' })
    const viewport = page.viewport()
    const area = options.clip ?? { x: 0, y: 0, width: viewport.width, height: viewport.height }
    const frames = []
    let stopped = false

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
      if (stopped) throw new Error('this clip is stopped - call record() again for a new clip')
      await step()
      const data = await page.screenshot({
        clip: area,
        type: 'png',
        encoding: 'base64',
        optimizeForSpeed: true,
      })
      frames.push(pngBlob(data))
    }

    const frameAt = (seconds) => {
      if (!frames.length) throw new Error('the clip has no frames yet')
      const index = Math.min(frames.length - 1, Math.max(0, Math.round(seconds * fps)))
      return frames[index]
    }

    const timedFrames = () =>
      frames.map((blob, index) => ({
        blob,
        timestamp: Math.round((index * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      }))

    const writeMp4 = async (path) => {
      const timed = timedFrames()
      const seconds = frames.length / fps
      const { width, height } = await frameSize(frames[0])
      let rate = bitrate ?? defaultBitrate(width, height, fps)
      if (maxBytes) rate = Math.min(rate, (maxBytes * 8) / seconds)
      for (let attempt = 1; ; attempt++) {
        const encoded = await encodeMp4(timed, { fps, bitrate: rate })
        const bytes = await savedBytes(await post('/@imp/mp4', { path, ...encoded }))
        if (!maxBytes || bytes <= maxBytes) return bytes
        if (attempt === MAX_SIZE_ATTEMPTS) {
          throw new Error(
            `clip.save('${path}') could not fit ${maxBytes} bytes - the smallest file has ${bytes} bytes; record fewer seconds or a smaller clip`,
          )
        }
        rate *= Math.min(SIZE_STEP, maxBytes / bytes)
      }
    }

    const writeGif = async (path) => {
      const data = await Promise.all(frames.map(blobBase64))
      const bytes = await savedBytes(
        await post('/@imp/gif', {
          path,
          fps,
          frames: data.map((frame, index) => ({ data: frame, timestamp: index / fps })),
        }),
      )
      if (maxBytes && bytes > maxBytes) {
        throw new Error(
          `clip.save('${path}') wrote ${bytes} bytes, over maxBytes ${maxBytes} - a GIF has no bitrate to lower; record fewer seconds or a smaller clip`,
        )
      }
      return bytes
    }

    const stop = async () => {
      if (stopped) return
      stopped = true
      await page.removeScriptToEvaluateOnNewDocument(identifier).catch(() => {})
      await page.evaluate((key) => globalThis[Symbol.for(key)]?.stop(), CLOCK_KEY).catch(() => {})
    }
    onTestEnd(stop)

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
      async still(path, seconds = 0) {
        const blob = frameAt(seconds)
        const kind = extension(path)
        if (kind !== 'png' && kind !== 'jpg' && kind !== 'jpeg') {
          throw new Error(`clip.still('${path}') writes a .png, .jpg or .jpeg file`)
        }
        const data = kind === 'png' ? await blobBase64(blob) : await jpegBase64(blob)
        await post('/@imp/save', { path, data })
        log(`  still: ${path}`)
      },
      async save(path) {
        if (!frames.length) throw new Error(`clip.save('${path}') has no frames to write`)
        const kind = extension(path)
        if (kind !== 'mp4' && kind !== 'gif') {
          throw new Error(`clip.save('${path}') writes a .mp4 or .gif file`)
        }
        const bytes = kind === 'mp4' ? await writeMp4(path) : await writeGif(path)
        log(`  clip: ${path} (${kilobytes(bytes)}, ${frames.length} frames)`)
        return { path, bytes, frames: frames.length, seconds: frames.length / fps }
      },
      stop,
    }
  }
}
