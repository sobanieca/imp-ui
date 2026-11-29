# E2E video recording - CDP frames, a GIF encode in imp, an MP4 encode in the browser

## Context

An AI agent that builds a frontend feature drives `imp test` turn by turn, see
`two-level-testing.md`. It needs a visual artifact that a human reviewer can watch, to check that
the feature works and looks correct. The agent must be able to drop that artifact straight into a
GitHub pull request. A still PNG screenshot on a failure, through `--screenshots <dir>`, shows no
movement.

The obvious path for a moving image is `page.screencast()` of puppeteer. That calls a system
`ffmpeg`. It breaks `native-toolchain.md` twice. It starts an external tool that is not one of the
approved exceptions of `imp test`. It also depends on a binary on the machine that imp does not
ship. So it would not work offline, inside the self-contained binary.

A video codec such as H.264, VP8 or VP9 comes as a C library with its own build per platform, such
as OpenH264, libvpx or FFmpeg. A pure Rust AV1 encoder exists, but it is large and slow. The browser
under test already holds a video encoder: Chrome exposes H.264, VP8, VP9 and AV1 through WebCodecs.
A GIF encoder is small, and a Rust crate covers it.

## Decision

`imp test` records the browser session of each e2e spec as an animated **GIF**, or as an **MP4**
video when `test.video.format` is `"mp4"`. It captures the frames over the Chrome DevTools
Protocol. imp encodes a GIF in the imp process, and the browser under test encodes an MP4. There is
no ffmpeg, no native addon, and no subprocess other than the browser under test, which is already
approved.

- **imp captures over CDP.** The runner page opens a CDP session on the puppeteer page that it
  already drives, with `page.createCDPSession()`. It calls `Page.startScreencast`, which gives JPEG
  frames, and it caps the width with `maxWidth` and `maxHeight`. Chrome streams a
  `Page.screencastFrame` event for each frame, with a timestamp. The runner collects the frames, and
  acknowledges each one with `Page.screencastFrameAck`. `Page.stopScreencast` ends the capture.
- **imp encodes a GIF in the imp process.** The runner posts the frames to the imp process when the
  spec ends. imp decodes each frame with the `image` crate, and encodes an animated GIF with the
  `gif` crate. Both compile into the binary. imp thins the frames to a target frame rate and caps
  the total duration. The delay of each frame comes from the timestamps, rounded on the running
  total, so a clip keeps its real speed.
- **The browser encodes an MP4.** The runner page thins the frames the same way, then gives them to
  a WebCodecs `VideoEncoder` with an `avc1` codec: H.264, High profile, with the level from the
  frame size and rate. The bitrate follows the frame size. The runner posts the encoded samples and
  the `avcC` description to the imp process.
- **imp writes the MP4 container in Rust.** A small muxer writes `ftyp`, `moov` and `mdat`, with
  `moov` first, so a browser can start to play before the download ends. The container holds no
  codec, so it needs no crate. A sample keeps its own duration, so a clip of uneven frames plays at
  real speed.
- **GIF stays the default.** A GIF embeds inline in the markdown of a pull request. So a reviewer
  sees the clip and downloads nothing, and that suits the handover from an agent to a reviewer. A
  GIF holds only full frames, so it is large. imp keeps a clip short, downscaled, and at a modest
  frame rate by default. An MP4 file is many times smaller, but GitHub plays it only from an upload
  into a comment.
- **imp records each spec automatically, and you turn the feature on with a flag or with the
  config.** Recording is off by default. It turns on with `--video <dir>`, which mirrors
  `--screenshots <dir>`, or with a `test.video` block in `imp.json`. When it is on, imp records the
  **whole session of a spec**, and writes one file per spec file. imp names the file with the
  existing `slug()` helper, under the given directory. The default is `.imp/videos/`, and git
  ignores it. A `finally` around the run always stops the screencast, and writes whatever frames imp
  captured. So a spec that crashes still gives a clip. A planned clip with a clock of its own is a
  separate decision, see `recorded-clips.md`.
- **The config lives in `test.video`.** `config.rs` validates it, beside `test.browser` and
  `test.entry`. The keys are `enable`, `fps`, `maxDuration` in seconds, `width` in pixels,
  `quality`, and `format`.

The CDP frames arrive over the browser connection. The MP4 encode runs in the browser that imp
already launched for the spec, and the GIF encode and the MP4 muxer stay in the imp process. So the
recording keeps the guarantee of no subprocess, in `native-toolchain.md` and
`two-level-testing.md`.

## Consequences

- An agent can produce a clip of a feature at work, and attach it to a pull request, so that a
  person verifies the function and the look and feel. It needs no external tool and no network.
- The `gif` crate adds little to the binary, and the `image` crate is already there for
  `imp resize`. The MP4 path adds no crate, because the codec is in the browser.
- The MP4 path depends on WebCodecs H.264 in the browser under test. Chrome for Testing and Chrome
  ship it, with a software encoder. A browser without it fails the recording, and the spec result
  stays as it is.
- A real-time screencast drops frames when the page is busy. That is correct for a review clip of a
  test. A smooth clip for people to watch needs a clock of its own, see `recorded-clips.md`.
- Recording adds capture time and encode time to each recorded spec. So it stays a choice. An
  `imp test --e2e` with no flag behaves exactly as before.
