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


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("src", type=Path)
parser.add_argument("dest", type=Path)
parser.add_argument("--all-fonts", action="store_true", help="also compress regular and bold Liberation Sans")
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--embed", action="store_true", help="write the engine image header from --record-prelude on stdin")
mode.add_argument("--embed-host", action="store_true", help="write the controller header from --record-host on stdin")
mode.add_argument("--runtime", action="store_true", help="pack binaries, optional services and assets from a build directory")
args = parser.parse_args()
src, dest = args.src, args.dest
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
        for name in ("font.so", "crypto.so", "intl.so", "graphics.so", "video.so", "audio.so"):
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
