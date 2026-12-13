"""Pack a built asset tree into a new directory. Requires liblz4 at build time."""
import argparse
import ctypes as c
from pathlib import Path
import shutil

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("src", type=Path)
parser.add_argument("dest", type=Path)
parser.add_argument("--all-fonts", action="store_true", help="also compress regular and bold Liberation Sans")
args = parser.parse_args()
src, dest = args.src, args.dest
lz4 = c.CDLL("liblz4.so.1")
lz4.LZ4_compress_HC.argtypes = [c.c_char_p, c.c_void_p, c.c_int, c.c_int, c.c_int]
fonts = sorted((src / "fonts").glob("*.ttf"))
if len(fonts) != 12:
    parser.error("Expected the twelve built-in fonts")
dest.mkdir()
(dest / "fonts").mkdir()
for path in [src / "web.js", *fonts]:
    target = dest / path.relative_to(src)
    if not args.all_fonts and path.name in ("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"):
        shutil.copyfile(path, target)
        continue
    data = path.read_bytes()
    if not 0 < len(data) <= 16 * 1024 * 1024:
        raise ValueError(f"Unsupported asset length for {path}")
    buf = c.create_string_buffer(lz4.LZ4_compressBound(len(data)))
    n = lz4.LZ4_compress_HC(data, buf, len(data), len(buf), 12)
    if n <= 0:
        raise ValueError(f"Cannot compress {path}")
    target.with_name(path.name + ".lz4").write_bytes(len(data).to_bytes(4, "little") + buf[:n])
for name in ["host.js", "editing.js", "scene_host.wasm", "encoding-indexes.bin", "ENCODING-LICENSE"]:
    shutil.copyfile(src / name, dest / name)
if (src / "web.slots").exists():
    shutil.copyfile(src / "web.slots", dest / "web.slots")
