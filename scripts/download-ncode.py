#!/usr/bin/env python3
"""Download the pinned Ncode source archive without requiring Git."""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

NCODE_REVISION = "32394a39d959532dc93a42903f454f5061ea9940"
ARCHIVE_URL = f"https://codeload.github.com/Markbmag/Ncode/zip/{NCODE_REVISION}"


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: download-ncode.py <destination>")
    destination = Path(sys.argv[1]).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    print(f"[Ncode] Downloading source archive {NCODE_REVISION} from GitHub...")
    request = urllib.request.Request(
        ARCHIVE_URL,
        headers={"User-Agent": "MBS-Ncode-bootstrap/1.0"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        archive_bytes = response.read()

    with tempfile.TemporaryDirectory(prefix="mbs-ncode-") as temp_dir:
        temp_root = Path(temp_dir)
        archive_path = temp_root / "ncode.zip"
        extracted = temp_root / "source"
        extracted.mkdir()
        archive_path.write_bytes(archive_bytes)

        with zipfile.ZipFile(archive_path) as archive:
            members = archive.infolist()
            if len(members) > 10000:
                raise RuntimeError("Ncode archive contains an unexpected number of files.")
            for member in members:
                if member.is_dir():
                    continue
                name = PurePosixPath(member.filename)
                if len(name.parts) < 2 or name.parts[0] in (".", ".."):
                    continue
                relative = Path(*name.parts[1:])
                if any(part in ("", ".", "..") for part in relative.parts):
                    raise RuntimeError(f"Unsafe path in Ncode archive: {member.filename}")
                if ".git" in relative.parts or "node_modules" in relative.parts or ".venv" in relative.parts:
                    continue
                target = (extracted / relative).resolve()
                if extracted not in target.parents:
                    raise RuntimeError(f"Unsafe extraction path: {member.filename}")
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output)

        required = [
            extracted / "frontend" / "package.json",
            extracted / "backend" / "requirements.txt",
        ]
        if not all(item.is_file() for item in required):
            raise RuntimeError("Downloaded Ncode archive is incomplete (frontend/backend manifests missing).")

        # Keep any existing local environment/data while filling the submodule directory.
        shutil.copytree(extracted, destination, dirs_exist_ok=True)

    print("[Ncode] Source is ready. Git is not required.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[Ncode] Bootstrap failed: {exc}", file=sys.stderr)
        raise
