#!/usr/bin/env python3
"""Package a tested Goose Surf runtime, its example and the release scorecard."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(root):
    paths = sorted(p for p in root.rglob("*") if p.is_file())
    return "".join(f"{sha(p)}  {p.relative_to(root)}\n" for p in paths).encode()


def archive(folder, target, epoch):
    # Retain executable bits, but exclude the build user's identity, path,
    # timestamps and umask. The same tested payload produces the same digest.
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
    parser.add_argument("version", help="prerelease tag, e.g. v0.1.0-alpha.1")
    parser.add_argument("platform", choices=("linux-x64", "ubuntu-24.04-x64"))
    parser.add_argument("--runtime", type=Path, required=True, help="directory produced by pack-assets.py --runtime")
    parser.add_argument("--dest", type=Path, default=ROOT / "out")
    args = parser.parse_args()
    if not re.fullmatch(r"v\d+\.\d+\.\d+-[a-z]+\.\d+", args.version):
        parser.error("Expected a tag such as v0.1.0-alpha.1")
    release = ROOT / "docs" / "releases" / args.version
    record = json.loads((release / "metrics.json").read_bytes())
    platform = record["packages"][args.platform]
    revision, run = record["engine"], record["benchmarks"]
    if record["version"] != args.version or not all(re.fullmatch("[a-f0-9]{40}", s) for s in (revision, run)):
        parser.error("Invalid version or commit in the release record")
    epoch = int(git("show", "-s", "--format=%ct", revision))
    args.dest.mkdir(parents=True, exist_ok=True)
    name = f"goose-surf-{args.version[1:]}-{args.platform}"
    with tempfile.TemporaryDirectory(dir=args.dest) as temp:
        stage = Path(temp) / name
        stage.mkdir()
        runtime = stage / "out"
        # Keep the exact bytes tested on the target distribution, including
        # fonts packed with that system's version of liblz4.
        if any(p.is_symlink() for p in args.runtime.rglob("*")):
            parser.error("Expected a packed runtime without symlinks")
        shutil.copytree(args.runtime, runtime)
        if hashlib.sha256(manifest(runtime)).hexdigest() != platform["manifestSha256"]:
            parser.error("Runtime differs from the one measured for this release. Check --runtime and the release record.")
        for path in ("LICENSE", "licenses/Apache-2.0.txt", "NOTICE", "FONT-LICENSE", "fonts/LICENSE",
                     "src/editing/LICENSE.md", "examples/screenshot.mjs",
                     "examples/package.json", "examples/package-lock.json", "tools/limited-browser", "tools/check-runtime"):
            (stage / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / path, stage / path)
        for path in ("metrics.json", "wpt-remaining.tsv", "playwright-remaining.tsv", "intl-remaining.tsv"):
            shutil.copyfile(release / path, stage / path)
        # Older releases predate the side-by-side client and host comparisons.
        for path in ("puppeteer-results.tsv", "wpt-native.tsv", "url-results.tsv",
                     "wpt-regressions.tsv", "intl-ubuntu-remaining.tsv"):
            if (release / path).is_file():
                shutil.copyfile(release / path, stage / path)
        shutil.copyfile(release / "README.md", stage / "SCORECARD.md")
        # The guide lives beside the scorecard in the source tree, but
        # becomes the entry point at the root of the extracted archive.
        guide = (release / "PACKAGE.md").read_text()
        guide = guide.replace("](README.md)", "](SCORECARD.md)").replace("](../../../tools/", "](tools/")
        (stage / "README.md").write_text(guide)
        # Read the frozen benchmark commit even after the README has been refreshed.
        for path in ("local-workloads.json", "runtime-size.json"):
            data = git("show", f"{run}:docs/{path}")
            if not revision.startswith(json.loads(data)["revision"]):
                parser.error(f"{path} does not describe the selected browser revision")
            (stage / path).write_bytes(data)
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
