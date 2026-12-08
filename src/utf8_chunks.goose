// Adapted from Cloudflare Kitesurf packages/engine/src/utf8-chunks.ts.
// Copyright (c) 2026 Cloudflare, Inc. Licensed under Apache-2.0.
import os;

fn unit(input: const u8[:], i: i64) -> i64 {
    return (input[2*i] as i64) + (input[2*i+1] as i64)*256;
}

fn high(c: i64) -> bool { return c >= 55296 && c <= 56319; }
fn low(c: i64) -> bool { return c >= 56320 && c <= 57343; }

fn encode_scalar(out: u8[>..]&, c: i64) {
    if c < 128 {
        out.push(c as u8);
    } else if c < 2048 {
        out.push((192 + c / 64) as u8);
        out.push((128 + c % 64) as u8);
    } else if c < 65536 {
        out.push((224 + c / 4096) as u8);
        out.push((128 + c / 64 % 64) as u8);
        out.push((128 + c % 64) as u8);
    } else {
        out.push((240 + c / 262144) as u8);
        out.push((128 + c / 4096 % 64) as u8);
        out.push((128 + c / 64 % 64) as u8);
        out.push((128 + c % 64) as u8);
    }
}

fn encode_chunk(input: const u8[:], start: i64, end: i64, out: u8[>..]&) {
    var i = start;
    while i < end {
        var c = unit(input, i);
        i += 1;
        if high(c) {
            if i < end && low(unit(input, i)) {
                c = 65536 + (c - 55296) * 1024 + unit(input, i) - 56320;
                i += 1;
            } else {
                c = 65533;
            }
        } else if low(c) {
            c = 65533;
        }
        encode_scalar(out, c);
    }
}

// Prototype transport: stdin is u32 LE chunk units, then UTF-16LE code units.
// Each stdout chunk is u32 LE byte length followed by that many UTF-8 bytes.
fn stream(input: const u8[:], requested: i64) {
    let count = input.len / 2;
    var limit = requested;
    if limit < 2 { limit = 2; }
    var start = 0;
    var chunk: u8[>..] = [];
    while start < count {
        var end = start + limit;
        if end > count { end = count; }
        if end < count && high(unit(input, end - 1)) { end -= 1; }
        chunk.clear();
        encode_chunk(input, start, end, chunk);
        let n = chunk.len;
        let size: u8[4] = [(n % 256) as u8, (n / 256 % 256) as u8,
            (n / 65536 % 256) as u8, (n / 16777216) as u8];
        write_stdout(size[0..]);
        write_stdout(chunk[0..]);
        start = end;
    }
}

fn main() {
    var packet: u8[>..] = [];
    read_stdin(packet, 4194309);
    if packet.len < 4 || packet.len % 2 != 0 || packet.len > 4194308 {
        abort("expected u32 LE chunk units and at most 4 MiB of UTF-16LE");
    }
    let limit = (packet[0] as i64) + (packet[1] as i64)*256
        + (packet[2] as i64)*65536 + (packet[3] as i64)*16777216;
    stream(packet[4..], limit);
}
