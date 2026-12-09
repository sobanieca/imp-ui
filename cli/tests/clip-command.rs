mod support;

use support::*;

const LATE_CLIP: &str = "import { expect, test } from 'imp/test'

const late = () => document.querySelector('counter-banner').shadowRoot.querySelector('#late-note')

test('records the late note', async ({ page, record }) => {
  const clip = await record({ fps: 30, viewport: { width: 320, height: 240 } })
  await page.click('#later')
  await clip.until(late)
  expect(clip.frames).toEqual(8)
  await clip.play(0.5)
  expect(clip.frames).toEqual(23)
  clip.still(0.5)
  expect(() => clip.still(-1)).toThrow('seconds from 0')
  await expect(() => record()).toThrow('once per test')
})

test('the page has its real clock again', async ({ page }) => {
  const start = await page.evaluate(() => performance.now())
  await page.waitForFunction((from) => performance.now() > from + 50, {}, start)
})
";

const BANNER_CLIP: &str = "import { test } from 'imp/test'

test('the banner', async ({ record }) => {
  const clip = await record({ fps: 10, viewport: { width: 320, height: 240 } })
  await clip.play(0.5)
})
";

const TINY_CLIP: &str = "import { test } from 'imp/test'

test('too large', async ({ record }) => {
  const clip = await record({ fps: 10, viewport: { width: 320, height: 240 }, maxBytes: 10 })
  await clip.play(0.5)
})
";

const LOW_BITRATE_CLIP: &str = "import { test } from 'imp/test'

test('by bitrate', async ({ record }) => {
  const clip = await record({ fps: 10, viewport: { width: 320, height: 240 }, bitrate: 5000 })
  await clip.play(2)
})

test('by maxBytes', async ({ record }) => {
  const clip = await record({ fps: 10, viewport: { width: 320, height: 240 }, maxBytes: 6000 })
  await clip.play(2)
})
";

fn read(path: std::path::PathBuf) -> Vec<u8> {
    std::fs::read(path).unwrap_or_default()
}

fn is_mp4(bytes: &[u8]) -> bool {
    bytes.get(4..8) == Some(b"ftyp".as_slice())
}

#[test]
fn clip_files_run_only_with_imp_clip() {
    let dir = TempDir::new();
    copy_directory(&fixture("test-e2e"), &dir.path);
    write(&dir.join("late.clip.js"), LATE_CLIP);
    let tests = run_imp(&["test", "--list"], &dir.path);
    let clips = run_imp(&["clip", "--list"], &dir.path);
    let named = run_imp(&["test", "late.clip.js"], &dir.path);
    let not_clip = run_imp(&["clip", "counter.spec.js"], &dir.path);
    check(
        tests.stdout.trim() == "[\"counter.spec.js\"]"
            && clips.stdout.trim() == "[\"late.clip.js\"]"
            && named.code != 0
            && named
                .stderr
                .contains("record it with 'imp clip late.clip.js'")
            && not_clip.code != 0
            && not_clip.stderr.contains("not a clip file: counter.spec.js"),
        format!(
            "imp test must leave clip files to imp clip:\n{}\n{}\n{}\n{}",
            tests.stdout, clips.stdout, named.stderr, not_clip.stderr
        ),
    );
}

#[test]
fn clip_records_into_the_video_folder() {
    if !has_browser() {
        return;
    }
    let dir = TempDir::new();
    copy_directory(&fixture("test-e2e"), &dir.path);
    write(&dir.join("late.clip.js"), LATE_CLIP);
    write(&dir.join("banner.clip.js"), BANNER_CLIP);

    let result = run_imp(&["clip", "late.clip.js"], &dir.path);
    let mp4 = read(dir.join(".imp/clips/late-records-the-late-note.mp4"));
    let jpg = read(dir.join(".imp/clips/late-records-the-late-note.jpg"));
    check(
        result.code == 0
            && result
                .stdout
                .contains("clip: .imp/clips/late-records-the-late-note.mp4")
            && !result.stdout.contains("warning")
            && is_mp4(&mp4)
            && jpg.starts_with(&[0xff, 0xd8]),
        format!(
            "imp clip must write an MP4 and a still into .imp/clips:\n{}\n{}",
            result.stdout, result.stderr
        ),
    );

    let result = run_imp(
        &["clip", "--video", "out", "--video-format", "gif"],
        &dir.path,
    );
    let banner = read(dir.join("out/banner.gif"));
    let late = read(dir.join("out/late-records-the-late-note.gif"));
    check(
        result.code == 0
            && result.stdout.contains("imp clip: 2 passed")
            && banner.starts_with(b"GIF89a")
            && late.starts_with(b"GIF89a"),
        format!(
            "--video and --video-format must choose the folder and the format:\n{}\n{}",
            result.stdout, result.stderr
        ),
    );

    write(
        &dir.join("imp.json"),
        "{\"clip\":{\"dir\":\"public\",\"format\":\"gif\"}}",
    );
    let result = run_imp(
        &["clip", "banner.clip.js", "--video-format", "mp4"],
        &dir.path,
    );
    check(
        result.code == 0
            && is_mp4(&read(dir.join("public/banner.mp4")))
            && !dir.join("public/banner.gif").exists(),
        format!(
            "--video-format must win over clip.format of imp.json:\n{}\n{}",
            result.stdout, result.stderr
        ),
    );
}

#[test]
fn clip_over_max_bytes_fails_and_writes_nothing() {
    if !has_browser() {
        return;
    }
    let dir = TempDir::new();
    copy_directory(&fixture("test-e2e"), &dir.path);
    write(&dir.join("tiny.clip.js"), TINY_CLIP);
    let result = run_imp(
        &["clip", "tiny.clip.js", "--video-format", "gif"],
        &dir.path,
    );
    check(
        result.code == 1
            && result.stdout.contains("over maxBytes 10")
            && !dir.join(".imp/clips/tiny.gif").exists(),
        format!(
            "a clip over maxBytes must fail and write no file:\n{}\n{}",
            result.stdout, result.stderr
        ),
    );
}

#[test]
fn clip_warns_when_the_bitrate_is_too_low() {
    if !has_browser() {
        return;
    }
    let dir = TempDir::new();
    copy_directory(&fixture("test-e2e"), &dir.path);
    write(&dir.join("low.clip.js"), LOW_BITRATE_CLIP);
    let result = run_imp(&["clip", "low.clip.js"], &dir.path);
    check(
        result.code == 0
            && is_mp4(&read(dir.join(".imp/clips/low-by-bitrate.mp4")))
            && is_mp4(&read(dir.join(".imp/clips/low-by-maxBytes.mp4")))
            && result.stdout.contains(
                "warning: .imp/clips/low-by-bitrate.mp4 is encoded at 5 kbps (0.007 bits per pixel), too low for 320x240 at 10 fps",
            )
            && result.stdout.contains("raise bitrate to at least 30720")
            && result.stdout.contains("raise maxBytes to about 7680"),
        format!(
            "a clip below the lowest clear bitrate must be written with a warning:\n{}\n{}",
            result.stdout, result.stderr
        ),
    );
}
