# E2E video recording - CDP frames, MP4 by default, a format flag

## Context

An e2e spec that fails in CI or on the machine of an agent is hard to understand from the log
alone. A still PNG screenshot on a failure, through `--screenshots <dir>`, shows the last state, but
not the steps that led to it. A video of the session shows what the page did while imp drove it.

The obvious path for a moving image is `page.screencast()` of puppeteer. That calls a system
`ffmpeg`. It breaks `native-toolchain.md` twice. It starts an external tool that is not one of the
approved exceptions of `imp test`. It also depends on a binary on the machine that imp does not
ship. So it would not work offline, inside the self-contained binary.

A video codec such as H.264, VP8 or VP9 comes as a C library with its own build per platform, such
as OpenH264, libvpx or FFmpeg. A pure Rust AV1 encoder exists, but it is large and slow. The browser
under test already holds a video encoder: Chrome exposes H.264, VP8, VP9 and AV1 through WebCodecs.
A GIF encoder is small, and a Rust crate covers it.

## Decision

`imp test --video <dir>` records the browser session of each e2e spec as an **MP4** video.
`--video-format gif` records an animated **GIF** instead. imp captures the frames over the Chrome
DevTools Protocol. The browser under test encodes an MP4, and imp encodes a GIF in the imp process.
There is no ffmpeg, no native addon, and no subprocess other than the browser under test, which is
already approved.

- **The recording is a tool to debug a spec.** A video for people to watch, such as a demo in a pull
  request, is a clip, see `recorded-clips.md`. A real-time screencast drops frames when the page is
  busy. That is correct for a recording of a test, and wrong for a demo.
- **Only the flags turn it on.** `--video <dir>` records, and `--video-format gif | mp4` selects the
  format. `--video-format` without `--video` is an error. `imp.json` has no key for the recording. A
  recording costs capture time and encode time, so a config key that turns it on for every run
  makes each run slower without a request.
- **MP4 is the default.** An MP4 file is many times smaller than a GIF of the same session, and a
  video player can seek in it. A person who debugs a spec plays the file on the machine, so the
  inline GIF view of a pull request gives no advantage here.
- **The recording settings are fixed.** imp thins the frames to 10 frames per second, caps the width
  at 800 pixels, and caps the length at 30 seconds. A debug recording needs no tuning.
- **imp captures over CDP.** The runner page opens a CDP session on the puppeteer page that it
  already drives, with `page.createCDPSession()`. It calls `Page.startScreencast`, which gives JPEG
  frames, and it caps the size with `maxWidth` and `maxHeight`. Chrome streams a
  `Page.screencastFrame` event for each frame, with a timestamp. The runner collects the frames, and
  acknowledges each one with `Page.screencastFrameAck`. `Page.stopScreencast` ends the capture.
- **The browser encodes an MP4.** The runner page thins the frames, then gives them to a WebCodecs
  `VideoEncoder` with an `avc1` codec: H.264, High profile, with the level from the frame size and
  rate. The bitrate follows the frame size. The runner posts the encoded samples and the `avcC`
  description to the imp process.
- **imp writes the MP4 container in Rust.** A small muxer writes `ftyp`, `moov` and `mdat`, with
  `moov` first, so a browser can start to play before the download ends. The container holds no
  codec, so it needs no crate. A sample keeps its own duration, so a video of uneven frames plays at
  real speed.
- **imp encodes a GIF in the imp process.** The runner posts the JPEG frames when the spec ends. imp
  decodes each frame with the `image` crate, and encodes an animated GIF with the `gif` crate. Both
  compile into the binary. The delay of each frame comes from the timestamps, rounded on the running
  total, so a GIF keeps its real speed.
- **imp writes one file per spec file.** It names the file after the spec file with the existing
  `slug()` helper, such as `<dir>/checkout.spec.js.mp4`. A `finally` around the run always stops
  the screencast, and writes whatever frames imp captured. So a spec that crashes still gives a
  video.

## Consequences

- An agent or a person can see what a failed spec did, without a tool to install and without a
  network.
- The `gif` crate adds little to the binary, and the `image` crate is already there for
  `imp resize`. The MP4 path adds no crate, because the codec is in the browser.
- The MP4 path depends on WebCodecs H.264 in the browser under test. Chrome for Testing and Chrome
  ship it, with a software encoder. A browser without it fails the recording, and the spec result
  stays as it is. `--video-format gif` then still works.
- A project cannot tune the frame rate, the width or the length of a debug recording.
- An `imp test --e2e` without `--video` behaves exactly as without the feature.
