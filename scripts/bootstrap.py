"""Prepare an isolated Windows runtime. Never install into the user's Python."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import secrets
import shutil
import ssl
import subprocess
import sys
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / ".runtime"
CACHE = RUNTIME / "downloads"
LOCK = ROOT / "runtime-lock.json"
PY = f"{sys.version_info.major}{sys.version_info.minor}"
IS_EMBEDDED = Path(sys.executable).resolve().parent == (RUNTIME / "python").resolve()
ENV = RUNTIME / ("python" if IS_EMBEDDED else "venv-" + PY)
EXE = ENV / ("python.exe" if IS_EMBEDDED else "Scripts/python.exe")
SITE = ENV / "Lib" / "site-packages"
READY = ENV / ".nest-ready"
PROBE = ("import sys,quickjs,spyrrow,packingsolver.irregular,packingsolver.box,"
         "packingsolver.boxstacks,pynest2d,pyclipper;"
         "sys.path.insert(0,sys.argv[1]);from native.engine_env import init_v8;"
         "assert init_v8().MiniRacer().eval('7*6')==42;assert quickjs.Context().eval('21*2')==42")
DIGEST = lambda data: hashlib.sha256(data).hexdigest()


def log(message):
    print(message, flush=True)


def check_path(p):
    if p.is_symlink() or (hasattr(p, "is_junction") and p.is_junction()) or ROOT not in p.resolve().parents:
        raise RuntimeError(f"目录异常，请检查 {p.name}")


def fetch(entry):
    parsed = urlsplit(entry["url"])
    name = parsed.path.rsplit("/", 1)[-1]
    size = entry["bytes"]
    if (parsed.scheme != "https" or parsed.hostname != "files.pythonhosted.org"
            or not name.endswith("-win_amd64.whl") or Path(name).name != name
            or not 0 < size <= 25 * 1024 * 1024):
        raise RuntimeError("依赖清单不正确，请重新获取源码 ZIP。")
    target = CACHE / name
    check_path(target)
    if target.is_file() and target.stat().st_size == size and DIGEST(target.read_bytes()) == entry["sha256"]:
        return target
    log(f"正在下载并校验 {entry['name']} {entry['version']} …")
    for attempt in range(3):
        try:
            req = Request(entry["url"], headers={"User-Agent": "Nest-Studio-CAD-Setup/2"})
            with urlopen(req, timeout=45, context=ssl.create_default_context()) as resp:
                if resp.url != entry["url"] or resp.status != 200:
                    raise OSError("下载地址不匹配")
                data = resp.read(size + 1)
            if len(data) != size or DIGEST(data) != entry["sha256"]:
                raise OSError("SHA-256 校验失败")
            temp = CACHE / (name + "." + secrets.token_hex(6) + ".tmp")
            temp.write_bytes(data)
            os.replace(temp, target)
            return target
        except (OSError, ValueError) as error:
            if attempt == 2:
                raise RuntimeError(f"无法下载 {name}。请检查网络或代理后重试。{error}") from error
            time.sleep(1 + attempt)


def install_wheel(wheel, location):
    # All entries are pinned CPython wheels whose payload lives in site-packages.
    # Refuse links, scripts, installation redirects and arbitrary archive paths.
    with ZipFile(wheel) as archive:
        for info in archive.infolist():
            rel = PurePosixPath(info.filename)
            if rel.parts[:2] == ("mini_racer-0.14.1.data", "purelib"):
                rel = PurePosixPath(*rel.parts[2:])
            if (rel.is_absolute() or not rel.parts or ".." in rel.parts or ":" in info.filename
                    or "\\" in info.filename or rel.parts[0].endswith(".data")
                    or rel.suffix.lower() in {".pth", ".bat", ".cmd", ".exe", ".vbs", ".ps1"}
                    or (info.external_attr >> 16) & 0o170000 == 0o120000):
                raise RuntimeError(f"依赖包内路径不符合预期 {rel}")
            if info.is_dir():
                continue
            out = location.joinpath(*rel.parts)
            if location.resolve() not in out.resolve().parents:
                raise RuntimeError("依赖包文件越界")
            out.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as inp, out.open("xb") as dest:
                shutil.copyfileobj(inp, dest)


def probe():
    if not EXE.is_file():
        return False
    try:
        return subprocess.run([str(EXE), "-I", "-B", "-X", "utf8", "-c", PROBE, str(ROOT)], cwd=ROOT,
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=30).returncode == 0
    except (subprocess.SubprocessError, OSError):
        return False


def configure():
    check_path(RUNTIME)
    check_path(ENV)
    if PY not in ("312", "313") or sys.platform != "win32" or platform.machine().lower() not in {"amd64","x86_64"}:
        raise RuntimeError("自动配置需要 Windows x64 和 Python 3.12 或 3.13。可使用项目中的 local.cmd。")
    RUNTIME.mkdir(exist_ok=True)
    import msvcrt
    # A second double-click waits for the first installation, never writes into it.
    with (RUNTIME / "setup.lock").open("a+b") as lock:
        for i in range(900):
            try:
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                break
            except OSError:
                if not i:
                    log("另一个窗口正在配置，等待完成…")
                time.sleep(1)
        else:
            raise RuntimeError("等待本机环境超时，请稍后再试。")
        key = DIGEST(LOCK.read_bytes() + str(ROOT).encode() + PY.encode())
        if READY.is_file() and READY.read_text(encoding="ascii") == key and probe():
            return
        info = json.loads(LOCK.read_bytes())
        wheels = [row for row in info["wheels"] if PY in row["python"]]
        if {r["name"] for r in wheels} != {"spyrrow", "packingsolver", "python-libnest2d", "pyclipper", "quickjs-ng", "mini-racer"}:
            raise RuntimeError("原生依赖清单不完整，请重新解压。")
        log("首次运行正在配置项目独立环境，完成后可断网启动。")
        check_path(CACHE)
        CACHE.mkdir(exist_ok=True)
        files = [fetch(row) for row in wheels]
        if not IS_EMBEDDED:
            import venv
            venv.EnvBuilder(with_pip=False, symlinks=False).create(ENV)
        else:
            # The official embeddable distribution ignores PYTHONPATH. Add only
            # the relative, private site directory to its isolated search path.
            pth = ENV / ("python" + PY + "._pth")
            pth.write_text("python" + PY + ".zip\n.\nLib/site-packages\n", encoding="ascii")
        check_path(SITE.parent)
        check_path(SITE)
        SITE.parent.mkdir(parents=True, exist_ok=True)
        staging = SITE.parent / ("setup-" + secrets.token_hex(6))
        staging.mkdir()
        try:
            for f in files:
                install_wheel(f, staging)
            previous = SITE.parent / ("previous-" + secrets.token_hex(6))
            if SITE.exists():
                SITE.rename(previous)
            try:
                staging.rename(SITE)
                if not probe():
                    raise RuntimeError("原生模块加载失败。请确认是 Windows x64，使用原目录重新启动或选择浏览器模式。")
            except BaseException:
                if SITE.exists():
                    SITE.rename(staging)
                if previous.exists():
                    previous.rename(SITE)
                raise
            # Preserve any previous installation in this project's runtime directory.
            READY.write_text(key, encoding="ascii")
            log("原生求解器校验成功。")
        finally:
            if staging.is_dir() and staging.resolve().parent == SITE.parent.resolve():
                shutil.rmtree(staging)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["start", "start-only", "status", "stop", "setup", "browser"])
    parser.add_argument("--port", type=int, default=5177)
    args = parser.parse_args()
    if args.action not in {"stop", "status", "browser"}:
        configure()
    if args.action == "setup":
        return 0
    mode = {"start": ["--native", "--start", "--open"], "start-only": ["--native", "--start"],
            "browser": ["--browser", "--start", "--open"], "stop": ["--stop"], "status": ["--status"]}
    exe = sys.executable if args.action in {"stop","status","browser"} else str(EXE)
    cmd = [exe, "-I", "-B", "-X", "utf8", str(ROOT / "server.py"), "--port", str(args.port), *mode[args.action]]
    return subprocess.call(cmd, cwd=ROOT)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"本机配置失败。{e}")
        log("请完整解压到可写目录，检查网络后双击 local.cmd 重试。")
        sys.exit(1)
