"""Pack assets, a native runtime or embedded scripts. Requires liblz4 at build time."""
import argparse
import ctypes as c
from hashlib import sha256
from pathlib import Path
import shutil
import struct
import sys


def pack(data):
    if not 0 < len(data) <= 16 * 1024 * 1024:
        raise ValueError(f"Unsupported asset length {len(data)}")
    buf = c.create_string_buffer(lz4.LZ4_compressBound(len(data)))
    n = lz4.LZ4_compress_HC(data, buf, len(data), len(buf), 12)
    if n <= 0:
        raise ValueError("Cannot compress asset")
    return len(data).to_bytes(4, "little") + buf[:n]


def embed(raw, dest, seal, host):
    # The source fingerprint is made by Goose for ordinary builds. When
    # distributing without source, identify the matching build by SHA-256.
    fmt, expected = "<4s4I", b"KSH4" if host else b"KSP6"
    magic, *sizes = struct.unpack_from(fmt, raw, 32)
    pos = 32 + struct.calcsize(fmt)
    if magic != expected or pos + sum(sizes) != len(raw):
        raise ValueError("Incomplete embedded program")
    sections = []
    for size in sizes:
        sections.append(pack(raw[pos:pos + size]))
        pos += size
    blob = struct.pack(fmt, magic, *map(len, sections)) + b"".join(sections)
    with dest.open("w", encoding="ascii") as out:
        for name, data in [("ks_keys", raw[:32] + seal), ("ks_blob", blob)]:
            if name == "ks_blob":
                out.write("_Alignas(4096) ")
            out.write(f"static const uint8_t {name}[] =\n")
            for pos in range(0, len(data), 64):
                out.write('"' + ''.join(f'\\x{x:02x}' for x in data[pos:pos + 64]) + '"\n')
            out.write(";\n")


def pack_pages(raw1_path, raw2_path, dest):
    def read_dump(path):
        data = path.read_bytes()
        if len(data) < 8 or data[:4] != b"KSPG":
            raise ValueError(f"Invalid page dump {path}")
        pos = 8
        regions = {}
        while pos + 24 <= len(data):
            idx, npages, used, probe_hash = struct.unpack_from("<IIQQ", data, pos)
            pos += 24
            nbytes = npages * 4096
            if pos + nbytes > len(data):
                raise ValueError(f"Truncated page dump {path}")
            regions[idx] = (used, probe_hash, data[pos:pos + nbytes])
            pos += nbytes
        return regions

    r1 = read_dump(raw1_path)
    r2 = read_dump(raw2_path)
    zero_page = bytes(4096)
    runs = []  # (idx, start_page, num_pages, kind, used, probe_hash, payload_bytes)
    for idx in sorted(r1):
        if idx not in r2:
            continue
        used1, h1, b1 = r1[idx]
        used2, h2, b2 = r2[idx]
        if used1 != used2 or h1 != h2 or len(b1) != len(b2):
            continue
        npages = len(b1) // 4096
        p = 0
        while p < npages:
            s = p * 4096
            p1 = b1[s:s + 4096]
            p2 = b2[s:s + 4096]
            if p1 != p2:
                p += 1
                continue
            kind = 0 if p1 == zero_page else 1
            start = p
            chunks = []
            while p < npages:
                ps = p * 4096
                a = b1[ps:ps + 4096]
                b = b2[ps:ps + 4096]
                if a != b or (kind == 0) != (a == zero_page):
                    break
                if kind == 1:
                    chunks.append(a)
                p += 1
            runs.append((idx, start, p - start, kind, used1, h1, b"".join(chunks)))

    # Format: 4 KiB-aligned header [magic "KSR1", nruns, hdr_bytes, 0] + PageRun[] + 4 KiB pages.
    raw_hdr_len = 16 + len(runs) * 40
    hdr_bytes = (raw_hdr_len + 4095) & ~4095
    ro_off = hdr_bytes
    header = bytearray(struct.pack("<4sIII", b"KSR1", len(runs), hdr_bytes, 0))
    payload = bytearray()
    for idx, start, num, kind, used, h, chunk in runs:
        off = ro_off if kind == 1 else 0
        header.extend(struct.pack("<IIIIQQQ", idx, start, num, kind, used, h, off))
        if kind == 1:
            payload.extend(chunk)
            ro_off += len(chunk)
    header.extend(bytes(hdr_bytes - len(header)))
    dest.write_bytes(bytes(header) + bytes(payload))


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("src", type=Path)
parser.add_argument("dest", type=Path)
parser.add_argument("--all-fonts", action="store_true", help="also compress regular and bold Liberation Sans")
parser.add_argument("--pages", type=Path, help="second --record-pages dump; intersect with src and write raw rodata image to dest")
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--embed", action="store_true", help="write the engine image header from --record-prelude on stdin")
mode.add_argument("--embed-host", action="store_true", help="write the controller header from --record-host on stdin")
mode.add_argument("--runtime", action="store_true", help="pack binaries, optional services and assets from a build directory")
args = parser.parse_args()
src, dest = args.src, args.dest
if args.pages:
    pack_pages(src, args.pages, dest)
    sys.exit(0)
if args.runtime:
    src, dest = src / "assets", dest / "assets"
try:
    lz4 = c.CDLL("liblz4.so.1")
except OSError:
    if not (args.embed or args.embed_host):
        raise
    print("Skipping the optional embedded program (missing liblz4)", file=sys.stderr)
    sys.exit(0)
lz4.LZ4_compress_HC.argtypes = [c.c_char_p, c.c_void_p, c.c_int, c.c_int, c.c_int]
if args.embed or args.embed_host:
    program = src / ("host.js" if args.embed_host else "web.js")
    digest = sha256(program.read_bytes()).digest()
    embed(sys.stdin.buffer.read(), dest, digest, args.embed_host)
    program.with_suffix(".seal").write_bytes(digest)
    sys.exit(0)

fonts = sorted((src / "fonts").glob("*.ttf"))
if len(fonts) != 12:
    parser.error("Expected the twelve built-in fonts")
if args.runtime:
    from engine_layout import engine_files
    binaries = (args.src / "ks-serve", *engine_files(args.src))
    args.dest.mkdir()
    for binary in binaries:
        shutil.copy(binary, args.dest / binary.name)
    if (args.src / "ks-modules").is_dir():
        modules = args.dest / "ks-modules"
        modules.mkdir()
        for name in ("net.so", "font.so", "crypto.so", "intl.so", "graphics.so", "video.so", "audio.so"):
            service = args.src / "ks-modules" / name
            if service.is_file():
                shutil.copy(service, modules / name)
dest.mkdir()
(dest / "fonts").mkdir()
for name in ("web", "host"):
    source = src / f"{name}.js"
    seal = src / f"{name}.seal"
    if seal.is_file() and seal.read_bytes() == sha256(source.read_bytes()).digest():
        shutil.copyfile(seal, dest / seal.name)
    elif name == "host":
        shutil.copyfile(source, dest / source.name)
    else:
        (dest / "web.js.lz4").write_bytes(pack(source.read_bytes()))
        if (src / "web.slots").exists():
            shutil.copyfile(src / "web.slots", dest / "web.slots")
for path in fonts:
    target = dest / path.relative_to(src)
    if not args.all_fonts and path.name in ("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"):
        shutil.copyfile(path, target)
    else:
        target.with_name(path.name + ".lz4").write_bytes(pack(path.read_bytes()))
for name in ["editing.js", "scene_host.wasm", "encoding-indexes.bin", "ENCODING-LICENSE", "UNICODE-LICENSE"]:
    shutil.copyfile(src / name, dest / name)
