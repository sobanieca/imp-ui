const AVC_LEVELS = [
  { code: '1f', frameSize: 3600, rate: 108_000 },
  { code: '20', frameSize: 5120, rate: 216_000 },
  { code: '28', frameSize: 8192, rate: 245_760 },
  { code: '2a', frameSize: 8704, rate: 522_240 },
  { code: '32', frameSize: 22_080, rate: 589_824 },
  { code: '33', frameSize: 36_864, rate: 983_040 },
  { code: '34', frameSize: 36_864, rate: 2_073_600 },
  { code: '3c', frameSize: 139_264, rate: 4_177_920 },
]

const BITS_PER_PIXEL = 0.1
// Below this, the H.264 encoder of Chrome runs out of bits: most frames hit its coarsest quantizer,
// and flat colours turn to blocks and bands. Twice the rate is sharp; this is the lowest rate that
// still looks clean.
const MIN_BITS_PER_PIXEL = 0.04
const KEYFRAME_SECONDS = 5
const QUEUE_LIMIT = 8

const avcCodec = (width, height, fps) => {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = AVC_LEVELS.find((entry) => blocks <= entry.frameSize && blocks * fps <= entry.rate)
  if (!level) throw new Error(`a video of ${width}x${height} at ${fps} fps is too large to encode`)
  return `avc1.6400${level.code}`
}

const evenSize = (value) => Math.max(2, Math.floor(value / 2) * 2)

export const defaultBitrate = (width, height, fps) =>
  Math.round(evenSize(width) * evenSize(height) * fps * BITS_PER_PIXEL)

export const bitsPerPixel = (bitrate, width, height, fps) => bitrate / (width * height * fps)

// The bitrate below which a video of this size looks blocky and blurred.
export const lowestClearBitrate = (width, height, fps) =>
  Math.ceil(evenSize(width) * evenSize(height) * fps * MIN_BITS_PER_PIXEL)

export async function frameSize(blob) {
  const bitmap = await createImageBitmap(blob)
  const size = { width: evenSize(bitmap.width), height: evenSize(bitmap.height) }
  bitmap.close()
  return size
}

// `alive` runs once per second of video. imp stops a runner page that sends no request for two
// minutes, and a long video takes more time than that to encode.
export async function encodeMp4(frames, { fps, bitrate, alive }) {
  const { width, height } = await frameSize(frames[0].blob)
  const samples = []
  let description = null
  let failure = null
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      if (metadata?.decoderConfig?.description) {
        description = new Uint8Array(metadata.decoderConfig.description.slice(0))
      }
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      samples.push({ data, timestamp: chunk.timestamp, key: chunk.type === 'key' })
    },
    error: (error) => {
      failure = error
    },
  })
  encoder.configure({
    codec: avcCodec(width, height, fps),
    width,
    height,
    bitrate: Math.max(1000, Math.round(bitrate)),
    bitrateMode: 'variable',
    framerate: fps,
    latencyMode: 'quality',
    avc: { format: 'avc' },
  })
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  const keyInterval = Math.max(1, Math.round(fps * KEYFRAME_SECONDS))
  const aliveInterval = Math.ceil(fps)
  for (const [index, { blob, timestamp }] of frames.entries()) {
    if (failure) break
    if (index % aliveInterval === 0) await alive()
    const bitmap = await createImageBitmap(blob)
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const frame = new VideoFrame(canvas, { timestamp })
    encoder.encode(frame, { keyFrame: index % keyInterval === 0 })
    frame.close()
    while (encoder.encodeQueueSize > QUEUE_LIMIT) {
      await new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true }))
    }
  }
  if (!failure) await encoder.flush()
  encoder.close()
  if (failure) throw failure
  if (!description) throw new Error('the video encoder gave no stream description')
  const last = frames.at(-1)
  return {
    width,
    height,
    description: description.toBase64(),
    duration: last.timestamp + last.duration,
    samples: samples
      .sort((first, second) => first.timestamp - second.timestamp)
      .map(({ data, timestamp, key }) => ({ data: data.toBase64(), timestamp, key })),
  }
}
