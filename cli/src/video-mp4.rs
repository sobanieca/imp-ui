use anyhow::{Result, anyhow, bail};
use base64::Engine;
use serde_json::Value;

const MEDIA_TIMESCALE: u64 = 90_000;
const MOVIE_TIMESCALE: u64 = 1_000;
const MICROSECONDS: u64 = 1_000_000;
const UNIT_MATRIX: [u32; 9] = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000];

pub struct Sample {
    pub data: Vec<u8>,
    pub timestamp: u64,
    pub key: bool,
}

pub struct VideoTrack {
    pub width: u16,
    pub height: u16,
    pub avc_config: Vec<u8>,
    pub duration: u64,
    pub samples: Vec<Sample>,
}

impl VideoTrack {
    pub fn from_json(value: &Value) -> Result<VideoTrack> {
        let decode = |text: &str| {
            base64::engine::general_purpose::STANDARD
                .decode(text)
                .map_err(|error| anyhow!("the video data is not valid base64 - {error}"))
        };
        let number = |key: &str| {
            value
                .get(key)
                .and_then(Value::as_f64)
                .ok_or_else(|| anyhow!("the encoded video has no '{key}'"))
        };
        let dimension = |key: &str| -> Result<u16> {
            let size = number(key)?;
            if !(1.0..=f64::from(u16::MAX)).contains(&size) {
                bail!("the video {key} {size} is out of range");
            }
            Ok(size as u16)
        };
        let samples = value
            .get("samples")
            .and_then(Value::as_array)
            .ok_or_else(|| anyhow!("the encoded video has no samples"))?
            .iter()
            .map(|sample| {
                Ok(Sample {
                    data: decode(sample.get("data").and_then(Value::as_str).unwrap_or(""))?,
                    timestamp: sample
                        .get("timestamp")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0)
                        .max(0.0) as u64,
                    key: sample.get("key").and_then(Value::as_bool).unwrap_or(false),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        if samples.is_empty() {
            bail!("the encoded video has no samples");
        }
        Ok(VideoTrack {
            width: dimension("width")?,
            height: dimension("height")?,
            avc_config: decode(
                value
                    .get("description")
                    .and_then(Value::as_str)
                    .ok_or_else(|| anyhow!("the encoded video has no stream description"))?,
            )?,
            duration: number("duration")?.max(0.0) as u64,
            samples,
        })
    }
}

fn boxed(kind: &[u8; 4], parts: &[&[u8]]) -> Vec<u8> {
    let size = 8 + parts.iter().map(|part| part.len()).sum::<usize>();
    let mut out = Vec::with_capacity(size);
    out.extend((size as u32).to_be_bytes());
    out.extend(kind);
    for part in parts {
        out.extend(*part);
    }
    out
}

fn full_box(kind: &[u8; 4], version: u8, flags: u32, body: &[u8]) -> Vec<u8> {
    let mut header = flags.to_be_bytes();
    header[0] = version;
    boxed(kind, &[&header, body])
}

#[derive(Default)]
struct Bytes(Vec<u8>);

impl Bytes {
    fn u16(mut self, value: u16) -> Self {
        self.0.extend(value.to_be_bytes());
        self
    }
    fn u32(mut self, value: u32) -> Self {
        self.0.extend(value.to_be_bytes());
        self
    }
    fn zeros(mut self, count: usize) -> Self {
        self.0.extend(std::iter::repeat_n(0, count));
        self
    }
    fn raw(mut self, bytes: &[u8]) -> Self {
        self.0.extend(bytes);
        self
    }
    fn matrix(self) -> Self {
        UNIT_MATRIX
            .iter()
            .fold(self, |bytes, value| bytes.u32(*value))
    }
}

fn scaled(microseconds: u64, timescale: u64) -> u64 {
    (microseconds * timescale + MICROSECONDS / 2) / MICROSECONDS
}

fn sample_durations(track: &VideoTrack) -> Vec<u32> {
    let times: Vec<u64> = track
        .samples
        .iter()
        .map(|sample| scaled(sample.timestamp, MEDIA_TIMESCALE))
        .collect();
    let end = scaled(track.duration, MEDIA_TIMESCALE).max(times.last().copied().unwrap_or(0) + 1);
    times
        .iter()
        .enumerate()
        .map(|(index, time)| {
            let next = times.get(index + 1).copied().unwrap_or(end);
            next.saturating_sub(*time).max(1) as u32
        })
        .collect()
}

fn time_to_sample(durations: &[u32]) -> Vec<u8> {
    let mut runs: Vec<(u32, u32)> = Vec::new();
    for duration in durations {
        match runs.last_mut() {
            Some((count, delta)) if delta == duration => *count += 1,
            _ => runs.push((1, *duration)),
        }
    }
    let body = runs.iter().fold(
        Bytes::default().u32(runs.len() as u32),
        |bytes, (count, delta)| bytes.u32(*count).u32(*delta),
    );
    full_box(b"stts", 0, 0, &body.0)
}

fn sync_samples(track: &VideoTrack) -> Vec<u8> {
    let keys: Vec<u32> = track
        .samples
        .iter()
        .enumerate()
        .filter(|(_, sample)| sample.key)
        .map(|(index, _)| index as u32 + 1)
        .collect();
    let body = keys
        .iter()
        .fold(Bytes::default().u32(keys.len() as u32), |bytes, key| {
            bytes.u32(*key)
        });
    full_box(b"stss", 0, 0, &body.0)
}

fn sample_entry(track: &VideoTrack) -> Vec<u8> {
    let mut compressor = [0u8; 32];
    let name = b"imp";
    compressor[0] = name.len() as u8;
    compressor[1..=name.len()].copy_from_slice(name);
    let body = Bytes::default()
        .zeros(6)
        .u16(1)
        .zeros(16)
        .u16(track.width)
        .u16(track.height)
        .u32(0x0048_0000)
        .u32(0x0048_0000)
        .u32(0)
        .u16(1)
        .raw(&compressor)
        .u16(0x0018)
        .u16(0xffff);
    let avcc = boxed(b"avcC", &[&track.avc_config]);
    let avc1 = boxed(b"avc1", &[&body.0, &avcc]);
    full_box(b"stsd", 0, 0, &[&1u32.to_be_bytes()[..], &avc1].concat())
}

fn sample_table(track: &VideoTrack, durations: &[u32], data_offset: u32) -> Vec<u8> {
    let count = track.samples.len() as u32;
    let chunks = Bytes::default().u32(1).u32(1).u32(count).u32(1);
    let sizes = track
        .samples
        .iter()
        .fold(Bytes::default().u32(0).u32(count), |bytes, sample| {
            bytes.u32(sample.data.len() as u32)
        });
    let offsets = Bytes::default().u32(1).u32(data_offset);
    boxed(
        b"stbl",
        &[
            &sample_entry(track),
            &time_to_sample(durations),
            &sync_samples(track),
            &full_box(b"stsc", 0, 0, &chunks.0),
            &full_box(b"stsz", 0, 0, &sizes.0),
            &full_box(b"stco", 0, 0, &offsets.0),
        ],
    )
}

fn movie(track: &VideoTrack, durations: &[u32], data_offset: u32) -> Vec<u8> {
    let media_duration: u64 = durations.iter().map(|duration| u64::from(*duration)).sum();
    let movie_duration =
        ((media_duration * MOVIE_TIMESCALE + MEDIA_TIMESCALE / 2) / MEDIA_TIMESCALE) as u32;
    let header = Bytes::default()
        .u32(0)
        .u32(0)
        .u32(MOVIE_TIMESCALE as u32)
        .u32(movie_duration)
        .u32(0x0001_0000)
        .u16(0x0100)
        .zeros(10)
        .matrix()
        .zeros(24)
        .u32(2);
    let track_header = Bytes::default()
        .u32(0)
        .u32(0)
        .u32(1)
        .u32(0)
        .u32(movie_duration)
        .zeros(8)
        .u16(0)
        .u16(0)
        .u16(0)
        .u16(0)
        .matrix()
        .u32(u32::from(track.width) << 16)
        .u32(u32::from(track.height) << 16);
    let media_header = Bytes::default()
        .u32(0)
        .u32(0)
        .u32(MEDIA_TIMESCALE as u32)
        .u32(media_duration as u32)
        .u16(0x55c4)
        .u16(0);
    let handler = Bytes::default()
        .u32(0)
        .raw(b"vide")
        .zeros(12)
        .raw(b"VideoHandler\0");
    let data_information = boxed(
        b"dinf",
        &[&full_box(
            b"dref",
            0,
            0,
            &[&1u32.to_be_bytes()[..], &full_box(b"url ", 0, 1, &[])].concat(),
        )],
    );
    let media_information = boxed(
        b"minf",
        &[
            &full_box(b"vmhd", 0, 1, &[0; 8]),
            &data_information,
            &sample_table(track, durations, data_offset),
        ],
    );
    let media = boxed(
        b"mdia",
        &[
            &full_box(b"mdhd", 0, 0, &media_header.0),
            &full_box(b"hdlr", 0, 0, &handler.0),
            &media_information,
        ],
    );
    let trak = boxed(
        b"trak",
        &[&full_box(b"tkhd", 0, 3, &track_header.0), &media],
    );
    boxed(b"moov", &[&full_box(b"mvhd", 0, 0, &header.0), &trak])
}

pub fn mux_mp4(track: &VideoTrack) -> Result<Vec<u8>> {
    let payload: usize = track.samples.iter().map(|sample| sample.data.len()).sum();
    if payload + 8 > u32::MAX as usize {
        bail!("the video is larger than 4 GB");
    }
    let durations = sample_durations(track);
    let file_type = boxed(
        b"ftyp",
        &[
            b"isom",
            &0x200u32.to_be_bytes(),
            b"isom",
            b"iso2",
            b"avc1",
            b"mp41",
        ],
    );
    let layout = movie(track, &durations, 0);
    let data_offset = (file_type.len() + layout.len() + 8) as u32;
    let moov = movie(track, &durations, data_offset);
    let mut out = Vec::with_capacity(data_offset as usize + payload);
    out.extend(file_type);
    out.extend(moov);
    out.extend(((payload + 8) as u32).to_be_bytes());
    out.extend(b"mdat");
    for sample in &track.samples {
        out.extend(&sample.data);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_u32(bytes: &[u8], at: usize) -> u32 {
        u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap())
    }

    fn top_level(bytes: &[u8]) -> Vec<(String, usize, usize)> {
        let mut boxes = Vec::new();
        let mut at = 0;
        while at < bytes.len() {
            let size = read_u32(bytes, at) as usize;
            boxes.push((
                String::from_utf8_lossy(&bytes[at + 4..at + 8]).into_owned(),
                at,
                size,
            ));
            at += size;
        }
        boxes
    }

    fn find(bytes: &[u8], kind: &[u8; 4]) -> usize {
        bytes
            .windows(4)
            .position(|window| window == kind)
            .expect("box present")
            - 4
    }

    fn track() -> VideoTrack {
        VideoTrack {
            width: 576,
            height: 768,
            avc_config: vec![1, 100, 0, 31, 0xff, 0xe0, 0],
            duration: 100_000,
            samples: (0..3)
                .map(|index| Sample {
                    data: vec![index as u8; 10 + index],
                    timestamp: index as u64 * 33_333,
                    key: index == 0,
                })
                .collect(),
        }
    }

    #[test]
    fn the_file_holds_ftyp_moov_and_mdat_in_order() {
        let bytes = mux_mp4(&track()).unwrap();
        let boxes = top_level(&bytes);
        let kinds: Vec<&str> = boxes.iter().map(|(kind, _, _)| kind.as_str()).collect();
        assert_eq!(kinds, ["ftyp", "moov", "mdat"]);
        assert_eq!(
            boxes.iter().map(|(_, _, size)| size).sum::<usize>(),
            bytes.len()
        );
    }

    #[test]
    fn the_chunk_offset_points_at_the_first_sample() {
        let bytes = mux_mp4(&track()).unwrap();
        let stco = find(&bytes, b"stco");
        let offset = read_u32(&bytes, stco + 16) as usize;
        assert_eq!(&bytes[offset..offset + 10], &[0u8; 10]);
        assert_eq!(&bytes[offset + 10..offset + 21], &[1u8; 11]);
    }

    #[test]
    fn equal_frame_durations_share_one_time_to_sample_run() {
        let bytes = mux_mp4(&track()).unwrap();
        let stts = find(&bytes, b"stts");
        assert_eq!(read_u32(&bytes, stts + 12), 1);
        assert_eq!(read_u32(&bytes, stts + 16), 3);
        assert_eq!(read_u32(&bytes, stts + 20), 3000);
    }

    #[test]
    fn only_key_frames_are_sync_samples() {
        let bytes = mux_mp4(&track()).unwrap();
        let stss = find(&bytes, b"stss");
        assert_eq!(read_u32(&bytes, stss + 12), 1);
        assert_eq!(read_u32(&bytes, stss + 16), 1);
    }
}
