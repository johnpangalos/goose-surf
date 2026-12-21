#!/usr/bin/env python3
"""Package a verified Goose Surf runtime, example, licenses and checksums."""

import argparse
import gzip
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(root):
    paths = sorted(p for p in root.rglob("*") if p.is_file())
    return "".join(f"{sha(p)}  {p.relative_to(root)}\n" for p in paths).encode()


def archive(folder, target, epoch):
    # Retain executable bits, but exclude build user identity, paths,
    # timestamps and umask so identical payloads produce identical digests.
    with target.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as zipped:
        with tarfile.open(fileobj=zipped, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for path in [folder, *sorted(folder.rglob("*"))]:
                if path.is_symlink() or not (path.is_dir() or path.is_file()):
                    raise SystemExit(f"Unexpected package entry {path}")
                info = tar.gettarinfo(str(path), str(path.relative_to(folder.parent)))
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                info.mtime = epoch
                info.mode = 0o755 if info.isdir() or info.mode & 0o111 else 0o644
                if info.isdir():
                    tar.addfile(info)
                else:
                    with path.open("rb") as source:
                        tar.addfile(info, source)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="release tag, e.g. v0.1.0-alpha.3")
    parser.add_argument("platform", choices=("linux-x64", "ubuntu-24.04-x64"))
    parser.add_argument("--runtime", type=Path, required=True, help="directory produced by pack-assets.py --runtime")
    parser.add_argument("--dest", type=Path, default=ROOT / "out")
    parser.add_argument("--epoch", type=int, default=None, help="commit Unix timestamp (defaults to git HEAD)")
    args = parser.parse_args()
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", args.version):
        parser.error("Expected a semantic version tag such as v0.1.0-alpha.3")
    epoch = args.epoch if args.epoch is not None else int(git("show", "-s", "--format=%ct", "HEAD"))
    args.dest.mkdir(parents=True, exist_ok=True)
    name = f"goose-surf-{args.version[1:]}-{args.platform}"
    release = ROOT / "docs" / "releases" / args.version
    with tempfile.TemporaryDirectory(dir=args.dest) as temp:
        stage = Path(temp) / name
        stage.mkdir()
        runtime = stage / "out"
        if any(p.is_symlink() for p in args.runtime.rglob("*")):
            parser.error("Expected a packed runtime without symlinks")
        shutil.copytree(args.runtime, runtime)
        for path in ("LICENSE", "licenses/Apache-2.0.txt", "NOTICE", "FONT-LICENSE", "fonts/LICENSE",
                     "src/editing/LICENSE.md", "examples/screenshot.mjs",
                     "examples/package.json", "examples/package-lock.json",
                     "tools/limited-browser", "tools/check-runtime"):
            (stage / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / path, stage / path)
        guide_src = release / "PACKAGE.md"
        if guide_src.is_file():
            guide = guide_src.read_text()
            guide = guide.replace("](../../../tools/", "](tools/")
            if (release / "README.md").is_file():
                shutil.copyfile(release / "README.md", stage / "SCORECARD.md")
                guide = guide.replace("](README.md)", "](SCORECARD.md)")
            (stage / "README.md").write_text(guide)
        for extra in ("metrics.json", "wpt-remaining.tsv", "playwright-remaining.tsv",
                      "intl-remaining.tsv", "puppeteer-results.tsv", "wpt-native.tsv",
                      "url-results.tsv", "wpt-regressions.tsv", "intl-ubuntu-remaining.tsv"):
            if (release / extra).is_file():
                shutil.copyfile(release / extra, stage / extra)
        (stage / "SHA256SUMS").write_bytes(manifest(stage))
        target = args.dest / (name + ".tar.gz")
        packed = Path(temp) / target.name
        archive(stage, packed, epoch)
        digest = sha(packed)
        packed.replace(target)
        sidecar = target.with_name(target.name + ".sha256")
        sidecar.write_text(f"{digest}  {target.name}\n")
        print(f"{target} ({target.stat().st_size} bytes)")
        print(sidecar.read_text(), end="")


if __name__ == "__main__":
    main()
