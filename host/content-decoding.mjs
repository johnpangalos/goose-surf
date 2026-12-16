// HTTP content codings for the Node adapter. Keep transfer framing and
// wire byte counts in the transport, upstream of these pull-based filters.
import zlib from 'node:zlib';

function decodingError(message, cause) {
  const code = cause?.code === 'ZSTD_error_frameParameter_windowTooLarge'
    ? 'ZSTD_WINDOW_SIZE_TOO_BIG' : 'CONTENT_DECODING_FAILED';
  return Object.assign(new Error(message), { code });
}

// HTTP gzip ends at the first DEFLATE stream. Gunzip would require its
// trailer and concatenate later members. Parse the variable-length header
// incrementally so a split name or comment never needs buffering.
function* gzipHeader() {
  if ((yield) !== 31 || (yield) !== 139 || (yield) !== 8) throw decodingError('Invalid gzip header');
  const flags = yield;
  if (flags & 224) throw decodingError('Invalid gzip flags');
  for (let i = 0; i < 6; i++) yield;
  if (flags & 4) {
    const length = (yield) + ((yield) << 8);
    for (let i = 0; i < length; i++) yield;
  }
  for (const bit of [8, 16]) if (flags & bit) while ((yield) !== 0) {}
  if (flags & 2) { yield; yield; }
}

function decoder(coding, first) {
  switch (coding) {
    case 'br': return zlib.createBrotliDecompress();
    case 'zstd': return zlib.createZstdDecompress({ params: { [zlib.constants.ZSTD_d_windowLogMax]: 23 } });
    case 'deflate': if ((first & 15) === 8) return zlib.createInflate();
  }
  return zlib.createInflateRaw();
}

async function* decode(source, coding) {
  let header = coding === 'gzip' ? gzipHeader() : null;
  header?.next();
  let stream, wake, ended = false;
  const notify = () => { wake?.(); wake = null; };
  try {
    for await (let chunk of source) {
      if (ended) continue;
      if (header) {
        let i = 0;
        while (i < chunk.length && header) if (header.next(chunk[i++]).done) header = null;
        chunk = chunk.subarray(i);
      }
      while (chunk.length) {
        if (!stream) {
          stream = decoder(coding, chunk[0]);
          stream.on('readable', notify);
          stream.on('error', notify);
        }
        // Drain output while the write is pending. A single compressed
        // chunk can expand well beyond the readable high-water mark.
        const before = stream.bytesWritten;
        let written = false;
        stream.write(chunk, () => { written = true; notify(); });
        while (true) {
          const data = stream.read();
          if (data) yield data;
          else if (stream.errored) throw decodingError(stream.errored.message, stream.errored);
          else if (written) break;
          else await new Promise(resolve => { wake = resolve; });
        }
        const used = stream.bytesWritten - before;
        if (used === chunk.length) break;
        // A zstd decoder can stop at the first frame in a write. Apply
        // the same history bound again to the next frame in that chunk.
        if (coding !== 'zstd') { ended = true; break; }
        if (!used && !before) throw decodingError('Invalid Zstandard frame');
        stream.destroy();
        stream = null;
        chunk = chunk.subarray(used);
      }
    }
  } finally {
    stream?.destroy();
  }
}

export function decodedBody(source, encoding) {
  if (!encoding) return source;
  const codings = encoding.toLowerCase().split(',', 11).map(s => s.trim());
  if (codings.length > 10 || codings.some(s => !['gzip', 'x-gzip', 'deflate', 'br', 'zstd'].includes(s))) return source;
  let body = source;
  for (const coding of codings.reverse()) body = decode(body, coding === 'x-gzip' ? 'gzip' : coding);
  body.cancel = () => source.cancel();
  return body;
}
