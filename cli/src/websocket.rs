//! WebSocket frames (RFC 6455) for both ends: the DevTools connection of `cdp` is a client, and the
//! dev server answers the socket of a mock.

use crate::http_server::{Request, Response};
use base64::Engine;
use sha1::{Digest, Sha1};
use std::io::{BufRead, BufReader, Error, ErrorKind, Read, Result, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{Receiver, Sender};
use std::time::Duration;

const ACCEPT_SUFFIX: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const VERSION: &str = "13";
const CONTINUATION: u8 = 0x0;
const TEXT: u8 = 0x1;
const CLOSE: u8 = 0x8;
const PING: u8 = 0x9;
const PONG: u8 = 0xA;
const MAX_MESSAGE: usize = 16 * 1024 * 1024;
/// A silent connection gets a ping after this time, and ends after the same time again.
const SILENCE: Duration = Duration::from_secs(30);
const NO_STATUS: u16 = 1005;
const BROKEN: u16 = 1006;
const UNSUPPORTED_DATA: u16 = 1003;
const INVALID_TEXT: u16 = 1007;
const TOO_BIG: u16 = 1009;

pub enum Masking {
    /// A client must mask. The key protects a proxy, not the content, so a zero key is enough here.
    Client,
    Server,
}

pub enum Outgoing {
    Text(String),
    Ping,
    Pong(Vec<u8>),
    Close(u16, String),
}

pub enum Incoming {
    Text(String),
    Close(u16, String),
}

fn frame(opcode: u8, payload: &[u8], masking: &Masking) -> Vec<u8> {
    let mask = match masking {
        Masking::Client => 0x80,
        Masking::Server => 0,
    };
    let mut frame = vec![0x80 | opcode];
    match payload.len() {
        length if length < 126 => frame.push(mask | length as u8),
        length if length <= usize::from(u16::MAX) => {
            frame.push(mask | 126);
            frame.extend((length as u16).to_be_bytes());
        }
        length => {
            frame.push(mask | 127);
            frame.extend((length as u64).to_be_bytes());
        }
    }
    if mask != 0 {
        frame.extend([0; 4]);
    }
    frame.extend(payload);
    frame
}

pub fn write_message(stream: &mut impl Write, message: &Outgoing, masking: &Masking) -> Result<()> {
    let bytes = match message {
        Outgoing::Text(text) => frame(TEXT, text.as_bytes(), masking),
        Outgoing::Ping => frame(PING, &[], masking),
        Outgoing::Pong(payload) => frame(PONG, payload, masking),
        Outgoing::Close(NO_STATUS, _) => frame(CLOSE, &[], masking),
        Outgoing::Close(code, reason) => {
            let mut payload = code.to_be_bytes().to_vec();
            payload.extend(reason.as_bytes());
            frame(CLOSE, &payload, masking)
        }
    };
    stream.write_all(&bytes)
}

fn read_frame(reader: &mut impl Read, room: usize) -> Result<(bool, u8, Vec<u8>)> {
    let mut head = [0u8; 2];
    reader.read_exact(&mut head)?;
    let length = match head[1] & 0x7F {
        126 => {
            let mut bytes = [0u8; 2];
            reader.read_exact(&mut bytes)?;
            u64::from(u16::from_be_bytes(bytes))
        }
        127 => {
            let mut bytes = [0u8; 8];
            reader.read_exact(&mut bytes)?;
            u64::from_be_bytes(bytes)
        }
        short => u64::from(short),
    };
    let mut mask = [0u8; 4];
    if head[1] & 0x80 != 0 {
        reader.read_exact(&mut mask)?;
    }
    if length > room as u64 {
        return Err(Error::from(ErrorKind::FileTooLarge));
    }
    let mut payload = vec![0u8; length as usize];
    reader.read_exact(&mut payload)?;
    for (index, byte) in payload.iter_mut().enumerate() {
        *byte ^= mask[index % 4];
    }
    Ok((head[0] & 0x80 != 0, head[0] & 0x0F, payload))
}

/// Reads up to the next text or the end of the connection. `answer` gets each pong to send.
pub fn read_message(
    reader: &mut impl Read,
    max: usize,
    mut answer: impl FnMut(Outgoing),
) -> Result<Incoming> {
    let mut message = Vec::new();
    loop {
        let (last, opcode, payload) = read_frame(reader, max - message.len())?;
        match opcode {
            CLOSE if payload.len() < 2 => return Ok(Incoming::Close(NO_STATUS, String::new())),
            CLOSE => {
                let code = u16::from_be_bytes([payload[0], payload[1]]);
                let reason = String::from_utf8_lossy(&payload[2..]).into_owned();
                return Ok(Incoming::Close(code, reason));
            }
            PING => answer(Outgoing::Pong(payload)),
            PONG => {}
            TEXT | CONTINUATION => {
                message.extend(payload);
                if last {
                    return String::from_utf8(message)
                        .map(Incoming::Text)
                        .map_err(|_| Error::from(ErrorKind::InvalidData));
                }
            }
            _ => return Err(Error::from(ErrorKind::Unsupported)),
        }
    }
}

pub fn is_upgrade(request: &Request) -> bool {
    request.method == "GET"
        && request
            .header("upgrade")
            .is_some_and(|value| value.eq_ignore_ascii_case("websocket"))
}

fn accept_key(key: &str) -> String {
    base64::engine::general_purpose::STANDARD
        .encode(Sha1::digest(format!("{key}{ACCEPT_SUFFIX}").as_bytes()))
}

/// The answer that opens the connection. Then it sends what `outgoing` gives and hands every text to
/// `on_text`. `on_close` runs once, whoever ended the connection. `sender` is the other end of
/// `outgoing`.
pub fn accept(
    request: &Request,
    sender: Sender<Outgoing>,
    outgoing: Receiver<Outgoing>,
    on_text: impl Fn(String) + Send + 'static,
    on_close: impl FnOnce(u16, String) + Send + 'static,
) -> Response {
    let key = request.header("sec-websocket-key").unwrap_or("");
    Response::upgrade(Box::new(move |reader, writer| {
        let (code, reason) = converse(reader, writer, sender, outgoing, on_text);
        on_close(code, reason);
    }))
    .header("upgrade", "websocket")
    .header("connection", "Upgrade")
    .header("sec-websocket-accept", &accept_key(key))
}

pub fn is_supported(request: &Request) -> bool {
    request.header("sec-websocket-version") == Some(VERSION)
        && request.header("sec-websocket-key").is_some()
}

fn converse(
    mut reader: BufReader<TcpStream>,
    mut writer: TcpStream,
    sender: Sender<Outgoing>,
    outgoing: Receiver<Outgoing>,
    on_text: impl Fn(String),
) -> (u16, String) {
    let _ = writer.set_read_timeout(Some(SILENCE));
    let _ = writer.set_write_timeout(Some(SILENCE));
    // One thread writes, so a page that reads slowly never holds up the mocks.
    let writing = std::thread::spawn(move || {
        for message in outgoing {
            let closes = matches!(message, Outgoing::Close(..));
            if write_message(&mut writer, &message, &Masking::Server).is_err() {
                let _ = writer.shutdown(Shutdown::Both);
                return;
            }
            if closes {
                return;
            }
        }
    });
    let mut pinged = false;
    let end = loop {
        match reader.fill_buf() {
            Ok([]) => break (BROKEN, String::new()),
            Ok(_) => pinged = false,
            Err(error) if is_timeout(&error) && !pinged => {
                pinged = true;
                let _ = sender.send(Outgoing::Ping);
                continue;
            }
            Err(_) => break (BROKEN, String::new()),
        }
        let problem = match read_message(&mut reader, MAX_MESSAGE, |pong| {
            let _ = sender.send(pong);
        }) {
            Ok(Incoming::Text(text)) => {
                on_text(text);
                continue;
            }
            Ok(Incoming::Close(code, reason)) => {
                let _ = sender.send(Outgoing::Close(code, String::new()));
                break (code, reason);
            }
            Err(error) => error,
        };
        let (code, reason) = match problem.kind() {
            ErrorKind::Unsupported => (UNSUPPORTED_DATA, "a mock socket takes text only"),
            ErrorKind::InvalidData => (INVALID_TEXT, "the text is not UTF-8"),
            ErrorKind::FileTooLarge => (TOO_BIG, "the message is over 16 MB"),
            _ => break (BROKEN, String::new()),
        };
        let _ = sender.send(Outgoing::Close(code, reason.into()));
        break (code, reason.into());
    };
    if end.0 == BROKEN {
        let _ = reader.get_ref().shutdown(Shutdown::Both);
    }
    // `on_close` lets go of the last sender, so the writer ends after its last message.
    drop(sender);
    drop(writing);
    end
}

fn is_timeout(error: &Error) -> bool {
    matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip(text: &str, masking: Masking) -> Option<String> {
        let mut bytes = Vec::new();
        write_message(&mut bytes, &Outgoing::Text(text.into()), &masking).unwrap();
        match read_message(&mut bytes.as_slice(), usize::MAX, |_| {}) {
            Ok(Incoming::Text(text)) => Some(text),
            _ => None,
        }
    }

    #[test]
    fn a_text_of_every_length_class_survives() {
        for length in [0, 125, 126, 65_535, 65_536] {
            let text = "a".repeat(length);
            assert_eq!(round_trip(&text, Masking::Client).as_ref(), Some(&text));
            assert_eq!(round_trip(&text, Masking::Server).as_ref(), Some(&text));
        }
    }

    #[test]
    fn a_masked_text_in_parts_with_a_ping_between_them_is_one_message() {
        let mut bytes = vec![0x01, 0x82, 1, 2, 3, 4, b'h' ^ 1, b'e' ^ 2];
        bytes.extend(frame(PING, b"?", &Masking::Client));
        bytes.extend([0x80, 0x01, b'y']);
        let mut pongs = Vec::new();
        let read = read_message(&mut bytes.as_slice(), 10, |pong| pongs.push(pong));
        assert!(matches!(read, Ok(Incoming::Text(text)) if text == "hey"));
        assert!(matches!(&pongs[..], [Outgoing::Pong(payload)] if payload == b"?"));
    }

    #[test]
    fn a_message_over_the_limit_is_refused_before_it_is_read() {
        let head = [0x81, 127, 0xFF, 0, 0, 0, 0, 0, 0, 0];
        let read = read_message(&mut head.as_slice(), 10, |_| {});
        assert!(matches!(read, Err(error) if error.kind() == ErrorKind::FileTooLarge));
    }

    #[test]
    fn the_accept_key_is_the_one_of_the_standard() {
        assert_eq!(
            accept_key("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }
}
