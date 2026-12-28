"""Nest Studio CAD loopback server. Native jobs are opt-in and isolated from the static site."""
from __future__ import annotations

import argparse
import hashlib
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import socket
import subprocess
import sys
import time
from urllib.parse import unquote, urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
STATIC = ROOT / "static"
MANIFEST = ROOT / "release-manifest.json"
PORT = 5177
HOST = "127.0.0.1"
NAME = "Nest Studio CAD"
HEALTH = "/_nest/health"
TYPES = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
    ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
    ".zip": "application/zip", ".woff2": "font/woff2",
}


class LocalError(Exception):
    pass


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def load_release():
    """Only immutable, checked web files can be served. No directory listings."""
    if STATIC.is_symlink() or STATIC.resolve().parent != ROOT:
        raise LocalError("请完整解压项目文件，保留 static 文件夹。")
    raw = MANIFEST.read_bytes()
    manifest = json.loads(raw)
    files = manifest["files"]
    if manifest.get("contentSha256"):
        canonical = json.dumps(files, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        if not hmac.compare_digest(checksum(canonical), manifest["contentSha256"]):
            raise LocalError("发布清单校验失败，请重新下载完整 ZIP。")
    public = {}
    for name, meta in files.items():
        if name == ".nojekyll":
            continue
        rel = PurePosixPath(name)
        if (not rel.parts or rel.as_posix() != name or rel.is_absolute() or "\\" in name or ":" in name
                or any(p.startswith(".") for p in rel.parts) or rel.suffix.lower() not in TYPES):
            raise LocalError("发布清单包含不支持的路径。")
        file = STATIC.joinpath(*rel.parts)
        if (file.is_symlink() or STATIC not in file.resolve().parents or not file.is_file()
                or file.stat().st_size != meta["bytes"] or meta["bytes"] > 25 * 1024**2):
            raise LocalError(f"文件缺失或不完整，请重新解压。  {name}")
        data = file.read_bytes()
        if not hmac.compare_digest(checksum(data), meta["sha256"]):
            raise LocalError(f"文件校验未通过，请重新解压。  {name}")
        public["/" + name] = (TYPES[rel.suffix.lower()], data)
    if "/index.html" not in public:
        raise LocalError("网页入口缺失。")
    public["/build-manifest.json"] = (TYPES[".json"], raw)
    return public


def identity(port):
    return checksum(os.fsencode(os.path.normcase(str(ROOT))) + b"\0" + str(port).encode())[:32]


def state_path(port):
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".cache"))
    return base / "NestStudioCAD-Local" / ("listener-" + identity(port) + ".json")


def address(port):
    return f"http://{HOST}:{port}/"



def handle_jobs(web):
    from urllib.parse import parse_qs
    server = web.server
    if server.pool is None:
        return web.reply(404)
    if (not web.local_host() or web.headers.get_all("X-Nest-Session") != [server.session]
            or web.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
            or ("Origin" in web.headers and web.headers.get_all("Origin") != ["http://" + server.local_host])):
        return web.reply(403)
    from native.jobs import MAX_INPUT, JobError, encode
    try:
        url = urlsplit(web.path)
        parts = url.path.split("/")[3:]
        if url.scheme or url.netloc or url.fragment:
            return web.reply(400)
        if web.command == "GET":
            query = parse_qs(url.query, max_num_fields=4)
            if not parts:
                return web.reply(200, encode(server.pool.list()), TYPES[".json"])
            if len(parts) == 1:
                body = server.pool.detail(parts[0], query.get("rev", [""])[0], query.get("full") == ["1"])
                return web.reply(204) if body is None else web.reply(200, body, TYPES[".json"])
        if web.command == "POST":
            if (web.headers.get_content_type() != "application/json" or "Transfer-Encoding" in web.headers
                    or len(web.headers.get_all("Content-Length", [])) != 1):
                return web.reply(400)
            size = int(web.headers["Content-Length"])
            if not 0 < size <= MAX_INPUT:
                raise JobError("单个任务的数据不能超过 12 MB。", 413)
            body = web.rfile.read(size)
            if len(body) != size:
                return web.reply(400)
            req = json.loads(body.decode("utf-8"))
            if not parts:
                return web.reply(201, encode(server.pool.submit(req)), TYPES[".json"])
            if len(parts) == 2:
                server.pool.act(*parts)
                return web.reply(204)
        return web.reply(404)
    except JobError as e:
        return web.reply(e.status, encode({"error": str(e)}), TYPES[".json"])
    except (TypeError, ValueError, KeyError, OverflowError, RecursionError):
        return web.reply(400, encode({"error": "任务参数无效。"}), TYPES[".json"])
    except OSError:
        return web.reply(500, encode({"error": "无法读写本机任务，请检查目录权限与磁盘空间。"}), TYPES[".json"])


def check_native():
    from importlib.util import find_spec
    for module in ("quickjs", "py_mini_racer", "spyrrow", "pynest2d", "packingsolver", "pyclipper"):
        if find_spec(module) is None:
            raise LocalError("本机计算环境未就绪。请双击启动脚本，或运行 local.cmd setup。")
    if not (ROOT / "native" / "shared.js").is_file():
        raise LocalError("缺少本机计算模块，请完整解压源码 ZIP。")


class Web(BaseHTTPRequestHandler):
    server_version = "NestStudio"
    sys_version = ""

    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def reply(self, status, body=b"", content="text/plain; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if self.command != "HEAD" and body:
            try:
                self.wfile.write(body)
            except (ConnectionError, TimeoutError):
                pass

    def local_host(self):
        return self.headers.get_all("Host") == [self.server.local_host]

    def do_GET(self):
        if not self.local_host():
            return self.reply(403)
        try:
            url = urlsplit(self.path)
            if url.scheme or url.netloc:
                return self.reply(400)
            path = unquote(url.path, errors="strict")
        except ValueError:
            return self.reply(400)
        if path == "/_nest/jobs" or path.startswith("/_nest/jobs/"):
            return handle_jobs(self)
        if path == HEALTH:
            return self.reply(200, self.server.health, TYPES[".json"])
        if path.endswith("/"):
            path += "index.html"
        item = self.server.assets.get(path)
        if not item:
            return self.reply(404)
        return self.reply(200, item[1], item[0])

    do_HEAD = do_GET

    def do_POST(self):
        if self.path == "/_nest/jobs" or self.path.startswith("/_nest/jobs/"):
            return handle_jobs(self)
        # Browsers cannot stop the service. Only the launcher with the matching
        # per-run key, held in a private file outside the served tree, may do so.
        if (not self.local_host() or self.path != "/_nest/stop" or "Origin" in self.headers
                or self.headers.get("Content-Length") != "0" or "Transfer-Encoding" in self.headers
                or not hmac.compare_digest(self.headers.get("X-Nest-Stop", "").encode(), self.server.key)):
            return self.reply(403)
        self.reply(204)
        self.server.stopping = True


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    request_queue_size = 64
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def health(port):
    # On Windows a refused loopback connection can take longer than two seconds.
    # A successful exclusive bind tells us immediately that no service is running.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((HOST, port))
            return None
        except OSError:
            pass
    conn = http.client.HTTPConnection(HOST, port, timeout=4)
    try:
        conn.request("GET", HEALTH)
        response = conn.getresponse()
        data = json.loads(response.read(2048))
        if (response.status != 200 or data.get("app") != NAME or data.get("folder") != identity(port)):
            raise ValueError
        return data
    except ConnectionRefusedError:
        return None
    except (OSError, http.client.HTTPException, AttributeError, ValueError):
        raise LocalError(f"端口 {port} 正在被另一个程序或另一个目录的服务使用。可用 --port 指定其他端口。") from None
    finally:
        conn.close()


def stop(port):
    running = health(port)
    if not running:
        print("此目录的本机服务没有运行。")
        return
    state = json.loads(state_path(port).read_bytes())
    if state["id"] != running.get("id"):
        raise LocalError("运行记录不匹配，未停止任何服务。")
    conn = http.client.HTTPConnection(HOST, port, timeout=3)
    try:
        conn.request("POST", "/_nest/stop", body=b"", headers={"X-Nest-Stop": state["key"]})
        if conn.getresponse().status != 204:
            raise LocalError("服务身份不匹配，未执行停止。")
    finally:
        conn.close()
    until = time.monotonic() + 6
    while time.monotonic() < until:
        time.sleep(0.15)
        try:
            current = health(port)
            if current is None or current["id"] != state["id"]:
                print("本机服务已停止。")
                return
        except LocalError:
            continue
    raise LocalError("未能确认本机服务已停止。")


def open_browser(port):
    url = address(port)
    if os.name == "nt":
        os.startfile(url)
    elif not webbrowser.open(url):
        print("请在浏览器打开 " + url)


def serve(port, launch, native):
    assets = load_release()
    path = state_path(port)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with LocalServer((HOST, port), Web) as server:
        key = secrets.token_hex(32)
        instance = secrets.token_hex(16)
        server.pool = None
        if native:
            from native.jobs import Pool
            server.pool = Pool()
            server.session = secrets.token_hex(24)
            mime, index = assets["/index.html"]
            marker = ('<meta name="nest-native" content="' + server.session + '">').encode()
            assets["/index.html"] = (mime, index.replace(b"</head>", marker + b"</head>", 1))
        server.assets = assets
        server.timeout = 0.25
        server.stopping = False
        server.key = key.encode("ascii")
        server.local_host = f"{HOST}:{port}"
        server.health = json.dumps({"app": NAME, "folder": identity(port), "id": instance,
                                    "native": native, "release": checksum(assets["/build-manifest.json"][1])}).encode()
        temp = path.with_suffix("." + instance + ".tmp")
        with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
            json.dump({"id": instance, "key": key}, f)
        os.replace(temp, path)
        try:
            print(NAME + "  " + address(port) + "  按 Ctrl+C 停止。", flush=True)
            if launch:
                open_browser(port)
            while not server.stopping:
                server.handle_request()
        except KeyboardInterrupt:
            pass
        finally:
            if server.pool is not None:
                server.pool.close()
            try:
                if json.loads(path.read_bytes()).get("id") == instance:
                    path.unlink()
            except (OSError, ValueError, AttributeError):
                pass


def main():
    parser = argparse.ArgumentParser(description="Nest Studio CAD 本机版")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--open", action="store_true", help="启动后在系统浏览器打开")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--native", action="store_true", help="运行本机原生计算服务与任务记录")
    mode.add_argument("--browser", action="store_true", help="仅运行浏览器计算版，无原生依赖")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--start", action="store_true", help="在后台启动本机服务")
    group.add_argument("--status", action="store_true", help="检查当前目录的本机服务")
    group.add_argument("--stop", action="store_true", help="仅停止此目录启动的本机服务")
    args = parser.parse_args()
    port = args.port
    if not 1024 <= port <= 65535:
        raise LocalError("请选择 1024 到 65535 之间的端口。")
    if args.stop:
        stop(port)
        return 0
    existing = health(port)
    if args.status:
        print((("本机后台运行中  " if existing.get("native") else "浏览器版运行中  ") if existing else "未启动  ") + address(port))
        return 0 if existing else 3
    if args.native:
        check_native()
    if existing and ((args.native and not existing.get("native")) or (args.browser and existing.get("native"))):
        raise LocalError("该端口已有另一种计算模式在运行，请停止后再切换。")
    if not existing and not args.start:
        serve(port, args.open, args.native)
        return 0
    if not existing:
        # Fail visibly if the archive is incomplete before detaching the worker.
        load_release()
        # Check writability before going into the background so a permissions
        # error is visible to the user who started this copy.
        directory = state_path(port).parent
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        probe = directory / ("check-" + secrets.token_hex(16) + ".tmp")
        probe.touch(mode=0o600, exist_ok=False)
        probe.unlink()
        flags = ({"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP}
                 if os.name == "nt" else {"start_new_session": True})
        child = subprocess.Popen([sys.executable, "-I", "-B", "-X", "utf8", str(ROOT / "server.py"),
                                  "--native" if args.native else "--browser", "--port", str(port)],
                                 cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, **flags)
        until = time.monotonic() + 20
        while time.monotonic() < until:
            time.sleep(0.2)
            existing = health(port)
            if existing or child.poll() is not None:
                break
        if not existing:
            raise LocalError("启动失败。请确认目录可写，并检查其他端口是否已启动同目录服务。")
    if existing.get("release") != checksum(MANIFEST.read_bytes()):
        raise LocalError("当前服务仍使用旧文件。请先停止本机版再重新启动。")
    print(NAME + "  " + address(port))
    if args.open:
        open_browser(port)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, KeyError, ValueError, TypeError, LocalError, http.client.HTTPException) as error:
        print("启动器提示  " + str(error), file=sys.stderr)
        sys.exit(1)
