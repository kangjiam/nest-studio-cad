"""Assemble only the exact web release authorized in release-manifest.json."""
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path, PurePosixPath
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "static"
OUT = ROOT / "dist"
MANIFEST = ROOT / "release-manifest.json"

def ensure(ok, reason):
    if not ok:
        raise ValueError(reason)

def inventory(folder):
    ensure(folder.is_dir() and not folder.is_symlink(), "missing static directory")
    files = {}
    for path in sorted(folder.rglob("*")):
        ensure(not path.is_symlink(), f"symlink refused {path.name}")
        if path.is_dir():
            continue
        relative = path.relative_to(folder).as_posix()
        parts = PurePosixPath(relative).parts
        ensure(path.is_file() and path.resolve().is_relative_to(folder.resolve()), "non-regular file")
        ensure(not any(p in {".git","jobs","raw","logs","node_modules",".env",".openai"} for p in parts), relative)
        ensure(relative==".nojekyll" or (not any(p.startswith(".") for p in parts) and path.suffix.lower() in {
            ".html",".json",".txt",".js",".css",".svg",".mjs",".zip",".wasm"}), relative)
        data=path.read_bytes()
        ensure(len(data)<25*1024*1024, f"file too large {relative}")
        if path.suffix==".wasm":
            ensure(data.startswith(b"\x00asm\x01\0\0\0"), f"not a WebAssembly binary {relative}")
        if path.suffix in {".js",".mjs",".html",".css"}:
            ensure(not re.search(rb"127\.0\.0\.1:\d+|localhost:\d+|/api/(?:sheet-|report-|nest|status)",data),f"local backend dependency {relative}")
        files[relative]={"bytes":len(data),"sha256":sha256(data).hexdigest()}
    return files

class References(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.page = page
    def handle_starttag(self,tag,attrs):
        for attr,value in attrs:
            if attr not in {"src","href"} or not value or value.startswith(("#","data:")):
                continue
            link=urlsplit(value)
            if link.scheme=="https" and tag=="a":
                continue
            ensure(not link.scheme and not link.netloc and not link.path.startswith("/"),f"non-local asset {value}")
            path=(self.page.parent/link.path).resolve()
            ensure(path.is_relative_to(SRC.resolve()) and path.exists(),f"broken reference {value}")

def build():
    manifest=json.loads(MANIFEST.read_text(encoding="utf-8"))
    files=inventory(SRC)
    ensure(files==manifest["files"],"release includes missing, extra or changed files")
    for rel in ["index.html","favicon.svg","isolation-worker.js","legal/index.html","legal/libnest2d-source.zip",
                "engines/libnest2d.mjs","engines/libnest2d.wasm","engines/dwg/export.mjs","engines/dwg/_framework/dotnet.js",
                "examples/gardeyn2.json","examples/NOTICE.txt","THIRD_PARTY_NOTICES.txt","cad-blades.sparrow-project.json"]:
        ensure(rel in files, f"required asset not found {rel}")
    for pattern,count in [("assets/packingsolver-*.wasm",1),("assets/sparrow_web_bg-*.wasm",4),
                          ("engines/dwg/_framework/ACadSharp.*.wasm",1),("engines/dwg/_framework/dotnet.native.*.wasm",1)]:
        ensure(len(list(SRC.glob(pattern)))==count,pattern)
    for page in ["index.html","legal/index.html"]:
        parser=References(SRC/page)
        parser.feed((SRC/page).read_text(encoding="utf-8-sig"))
    ensure(not OUT.exists() or (OUT.is_dir() and not OUT.is_symlink() and not any(OUT.iterdir())),
           "Use a clean checkout, dist must be empty")
    OUT.mkdir(exist_ok=True)
    for name,meta in files.items():
        data=(SRC/name).read_bytes()
        ensure(sha256(data).hexdigest()==meta["sha256"],name)
        target=OUT/name
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
    ensure(inventory(OUT)==files,"distribution differs from checked inputs")
    (OUT/"build-manifest.json").write_bytes(MANIFEST.read_bytes())
    print(f"Checked {len(files)} static files and their SHA-256 digests.")
    # Package the already-verified public assets, without altering any site file.
    import sys
    sys.path.insert(0, str(ROOT / "scripts"))
    from build_windows import build_portable
    build_portable(OUT)

if __name__=="__main__":
    build()
