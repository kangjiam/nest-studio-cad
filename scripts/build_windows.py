"""Cross-compile a Windows portable EXE from the verified site. No module downloads."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from windows_resources import resource_object

NAME = "Nest-Studio-CAD.exe"
WINDOWS = Path(__file__).resolve().parents[1] / "windows"


def entry(archive, name, data):
    item = ZipInfo(name, date_time=(2000, 1, 1, 0, 0, 0))
    item.create_system = 3
    item.external_attr = 0o100644 << 16
    archive.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def check_binary(data):
    if data[:2] != b"MZ" or not 1_000_000 < len(data) < 75_000_000:
        raise ValueError("unexpected Windows executable")
    pe = struct.unpack_from("<I", data, 0x3c)[0]
    if data[pe:pe+6] != b"PE\0\0\x64\x86" or struct.unpack_from("<H", data, pe+24+68)[0] != 2:
        raise ValueError("expected Windows GUI x64")
    if not struct.unpack_from("<I", data, pe+24+112+16)[0]:
        raise ValueError("missing Windows resources")


def build_portable(out):
    manifest = (out / "build-manifest.json").read_bytes()
    files = json.loads(manifest)["files"]
    env = dict(os.environ, CGO_ENABLED="0", GOWORK="off", GOENV="off", GOPROXY="off",
               GOTOOLCHAIN="local", GOFLAGS="")
    go = shutil.which("go")
    if not go:
        raise RuntimeError("Building the Windows download needs Go 1.23 or later")
    goroot = Path(subprocess.check_output([go, "env", "GOROOT"], env=env, text=True).strip())
    with TemporaryDirectory(prefix="nest-portable-") as tmp:
        work = Path(tmp)
        for name in ("go.mod", "main_windows.go", "serve.go", "serve_test.go"):
            shutil.copyfile(WINDOWS / name, work / name)
        with ZipFile(work / "bundle.zip", "w") as z:
            for name, item in sorted(files.items()):
                if name == ".nojekyll":
                    continue
                data = (out / name).read_bytes()
                if len(data) != item["bytes"] or hashlib.sha256(data).hexdigest() != item["sha256"]:
                    raise ValueError(f"changed after site verification: {name}")
                entry(z, name, data)
            entry(z, "build-manifest.json", manifest)
            entry(z, "legal/go-LICENSE.txt", (goroot / "LICENSE").read_bytes())
        subprocess.run([go, "test", "-trimpath", "-buildvcs=false", "."], cwd=work, env=env, check=True)
        (work / "app_windows_amd64.syso").write_bytes(resource_object())
        env.update(GOOS="windows", GOARCH="amd64", GOAMD64="v1")
        subprocess.run([go, "build", "-trimpath", "-buildvcs=false", "-mod=readonly",
                        "-ldflags=-H=windowsgui -s -w", "-o", NAME, "."],
                       cwd=work, env=env, check=True)
        data = (work / NAME).read_bytes()
        check_binary(data)
    sha = hashlib.sha256(data).hexdigest()
    (out / NAME).write_bytes(data)
    (out / (NAME + ".sha256")).write_bytes((sha + "  " + NAME + "\n").encode("ascii"))
    print(f"{NAME}  {len(data)} bytes  SHA-256 {sha}")
